import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ENDPOINTS,
  WASTE_KINDS,
  WasteKindSchema,
  type WasteFinding,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace } from '../workspace';
import {
  Empty,
  PageHeader,
  Panel,
  QueryState,
  humanize,
  money,
} from '../components/ui';
import './efficiency.css';

function CreateRule({ finding }: { finding: WasteFinding }) {
  const { roles, headers } = useWorkspace();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const canCreate = roles.some((role) => role === 'em' || role === 'reviewer');
  return (
    <div className="stack">
      <button
        disabled={!canCreate || pending}
        onClick={async () => {
          setPending(true);
          setError('');
          setMessage('');
          try {
            const result = await apiCall(ENDPOINTS.createRuleFromFinding, {
              headers,
              params: { id: finding.id },
              body: {},
            });
            setMessage(
              result.created ? 'Proposed rule created' : 'Already proposed',
            );
            await client.invalidateQueries(undefined, { cancelRefetch: false });
          } catch (cause) {
            setError(
              cause instanceof Error ? cause.message : 'Could not create rule',
            );
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? 'Creating…' : 'Create rule'}
      </button>
      {!canCreate && (
        <span className="muted small">EM or reviewer role required.</span>
      )}
      {message && (
        <span role="status">
          {message}. <Link to="/context">View context rules</Link>
        </span>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}

export function EfficiencyPage() {
  const { org, team, setTeam } = useWorkspace();
  const [agent, setAgent] = useState('');
  const [model, setModel] = useState('');
  const [kind, setKind] = useState('');
  const query = {
    ...(team ? { team } : {}),
    ...(agent ? { agent } : {}),
    ...(model ? { model } : {}),
    ...(kind ? { kind: WasteKindSchema.parse(kind) } : {}),
  };
  const result = useData(
    'efficiency',
    (headers) => apiCall(ENDPOINTS.listWasteFindings, { headers, query }),
    JSON.stringify(query),
  );
  const findings = [...(result.data?.findings ?? [])].sort(
    (a, b) => b.wastedUsd - a.wastedUsd || a.id.localeCompare(b.id),
  );
  const models = [
    ...new Set([
      ...(org?.agents.map((a) => a.defaultModel) ?? []),
      ...findings.flatMap((f) => (f.model ? [f.model] : [])),
      ...(model ? [model] : []),
    ]),
  ].sort();
  return (
    <div className="efficiency-page stack">
      <PageHeader
        title="Efficiency"
        eyebrow="LESS WASTE · MORE PROGRESS"
        description="Find repeated work, retain useful context, and propose better guidance."
      />
      <div className="efficiency-controls">
        <label>
          Finding team
          <select value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="">All teams</option>
            {org?.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Finding agent
          <select value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">All agents</option>
            {org?.agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Finding model
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="">All models</option>
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Finding kind
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">All kinds</option>
            {WASTE_KINDS.map((k) => (
              <option key={k} value={k}>
                {humanize(k)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <QueryState query={result}>
        <Panel
          title="Estimated waste"
          meta="Findings may overlap; these are not unique billing savings."
        >
          <dl className="efficiency-metrics">
            <div>
              <dt>Wasted USD</dt>
              <dd>{money(result.data?.totals.wastedUsd ?? 0)}</dd>
            </div>
            <div>
              <dt>Wasted tokens</dt>
              <dd>
                {(result.data?.totals.wastedTokens ?? 0).toLocaleString()}
              </dd>
            </div>
            <div>
              <dt>Findings</dt>
              <dd>{result.data?.totals.count ?? 0}</dd>
            </div>
          </dl>
          <ul className="efficiency-kinds">
            {WASTE_KINDS.map((k) => (
              <li key={k}>
                {humanize(k)}: {result.data?.totals.byKind[k]?.count ?? 0} ·{' '}
                {money(result.data?.totals.byKind[k]?.wastedUsd ?? 0)}
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Waste findings" meta="Ranked by estimated wasted USD">
          {findings.length ? (
            <div
              className="table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Scrollable waste findings"
            >
              <table aria-label="Waste findings">
                <thead>
                  <tr>
                    {[
                      'Kind',
                      'Title and evidence',
                      'Run',
                      'Agent',
                      'Model',
                      'Wasted tokens',
                      'Wasted USD',
                      'Suggestion',
                      'Rule',
                    ].map((h) => (
                      <th scope="col" key={h}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {findings.map((f) => (
                    <tr key={f.id}>
                      <td>{humanize(f.kind)}</td>
                      <th scope="row">
                        <details>
                          <summary>{f.title}</summary>
                          <p>{f.detail}</p>
                          <p>Evidence span IDs</p>
                          <ul>
                            {f.evidenceSpanIds.map((id) => (
                              <li key={id}>
                                <code>{id}</code>
                              </li>
                            ))}
                          </ul>
                        </details>
                        {f.repoId && (
                          <Link to={`/repos/${f.repoId}/context`}>
                            Repo context
                          </Link>
                        )}
                      </th>
                      <td>
                        <Link to={`/runs/${f.runId}`}>
                          Run {f.runId.slice(-6)}
                        </Link>
                      </td>
                      <td>
                        {org?.agents.find((a) => a.id === f.agentId)?.name ??
                          f.agentId}
                      </td>
                      <td>{f.model ?? 'Unknown'}</td>
                      <td>{f.wastedTokens.toLocaleString()}</td>
                      <td data-waste-usd={f.wastedUsd}>{money(f.wastedUsd)}</td>
                      <td>{f.suggestion.text}</td>
                      <td>
                        <CreateRule finding={f} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No waste findings"
              text="No findings match these filters. Try another team or kind."
            />
          )}
        </Panel>
      </QueryState>
    </div>
  );
}
