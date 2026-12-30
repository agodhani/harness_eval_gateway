import { http, HttpResponse } from 'msw';
import {
  API_PREFIX,
  WASTE_KINDS,
  CreateRuleFromFindingBodySchema,
  type WasteFinding,
  type ListWasteFindingsResponse,
} from '@flightdeck/contracts';
import {
  API_FIXTURES,
  contextRuleFixture,
} from '@flightdeck/contracts/fixtures';
import { agents, teams, repos, AT, id } from './fixtures';
import { store } from './store';

const findings: WasteFinding[] = WASTE_KINDS.map((kind, i) => ({
  ...API_FIXTURES.listWasteFindings.response.findings[0]!,
  id: `waste_${kind}_mock_${i}`,
  kind,
  runId: store.runs[i % store.runs.length]!.id,
  agentId: agents[i % agents.length]!.id,
  model: agents[i % agents.length]!.defaultModel,
  teamId: teams[0]!.id,
  repoId: repos[0]!.id,
  title: `Avoid ${kind.replaceAll('_', ' ')}`,
  wastedUsd: 6 - i,
  detectedAt: AT,
}));
const missing = () =>
  HttpResponse.json(
    { error: { code: 'not_found', message: 'Not found' } },
    { status: 404 },
  );
export const efficiencyHandlers = [
  http.get(`${API_PREFIX}/efficiency/findings`, ({ request }) => {
    const query = new URL(request.url).searchParams;
    const filtered = findings.filter(
      (f) =>
        [
          ['team', f.teamId],
          ['agent', f.agentId],
          ['model', f.model],
          ['repo', f.repoId],
          ['kind', f.kind],
          ['run', f.runId],
        ].every(
          ([key, value]) => !query.get(key!) || query.get(key!) === value,
        ) &&
        (!query.get('since') || f.detectedAt >= query.get('since')!),
    );
    const byKind = Object.fromEntries(
      WASTE_KINDS.map((kind) => [kind, { count: 0, wastedUsd: 0 }]),
    ) as ListWasteFindingsResponse['totals']['byKind'];
    for (const f of filtered) {
      byKind[f.kind]!.count++;
      byKind[f.kind]!.wastedUsd += f.wastedUsd;
    }
    return HttpResponse.json({
      findings: filtered.slice(
        0,
        Number(query.get('limit') ?? filtered.length),
      ),
      totals: {
        count: filtered.length,
        wastedTokens: filtered.reduce((n, f) => n + f.wastedTokens, 0),
        wastedUsd: filtered.reduce((n, f) => n + f.wastedUsd, 0),
        byKind,
      },
    });
  }),
  http.post(
    `${API_PREFIX}/efficiency/findings/:id/rule`,
    async ({ params, request }) => {
      const persona = request.headers.get('X-Flightdeck-Persona');
      if (!['maya_em', 'dev_reviewer'].includes(persona ?? ''))
        return HttpResponse.json(
          {
            error: {
              code: 'forbidden',
              message: 'EM or reviewer role required',
            },
          },
          { status: 403 },
        );
      const finding = findings.find((f) => f.id === params.id);
      if (!finding) return missing();
      const existing = store.rules.find((rule) =>
        rule.evidenceRefs.includes(`waste:${finding.id}`),
      );
      if (existing)
        return HttpResponse.json({ rule: existing, created: false });
      const edits = CreateRuleFromFindingBodySchema.parse(await request.json());
      const rule = {
        ...contextRuleFixture,
        id: id('ctx', 100 + findings.indexOf(finding)),
        repoId: finding.repoId,
        status: 'proposed' as const,
        body: edits.body ?? finding.suggestion.text,
        scopeGlobs: edits.scopeGlobs ?? finding.suggestion.scopeGlobs ?? ['**'],
        evidenceRefs: [`waste:${finding.id}`, ...finding.evidenceSpanIds],
      };
      store.rules.push(rule);
      return HttpResponse.json({ rule, created: true }, { status: 201 });
    },
  ),
  http.get(`${API_PREFIX}/repos/:repoId/context-pack`, ({ params }) =>
    repos.some((repo) => repo.id === params.repoId)
      ? HttpResponse.json({
          ...API_FIXTURES.getRepoContextPack.response,
          repoId: params.repoId,
        })
      : missing(),
  ),
];
