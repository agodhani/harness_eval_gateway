import * as c from '@flightdeck/contracts';
import * as f from '@flightdeck/contracts/fixtures';
import { mockRunTrace } from './telemetry-trace';
import {
  AT,
  id,
  agents,
  teams,
  people,
  repos,
  tickets,
  makeRuns,
  makeApprovals,
  makeArrival,
  makeRules,
  policy,
  ledger,
  scorecards,
  personIds,
} from './fixtures';

export function createDemoStore() {
  const runs = makeRuns();
  return {
    runs,
    integrations: (['scm', 'ci', 'tracker', 'webhook'] as const).map(
      (kind) =>
        ({
          kind,
          provider:
            kind === 'tracker' ? 'seed' : kind === 'webhook' ? 'github' : 'sim',
          mode: 'simulated',
          connected: false,
          detail:
            kind === 'webhook'
              ? 'Not configured — set GITHUB_WEBHOOK_SECRET'
              : 'Offline simulator',
        }) satisfies c.IntegrationStatus,
    ) as c.IntegrationStatus[],
    approvals: makeApprovals(runs),
    arrivals: [
      makeArrival(0, 'auto_merge'),
      makeArrival(1, 'standard'),
      makeArrival(2, 'high_risk'),
      makeArrival(3, 'triage'),
      makeArrival(4, 'bounced'),
    ],
    rules: makeRules(),
    alerts: [] as c.Alert[],
    incidents: [] as c.Incident[],
    tampered: false,
    flood: false,
    draft: undefined as c.PolicyBundle | undefined,
    policy: structuredClone(policy),
    sequence: 0,
  };
}
export const store = createDemoStore();
const listeners = new Set<(event: c.SseEvent) => void>();
export function subscribe(listener: (event: c.SseEvent) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function publish(event: c.SseEvent) {
  for (const listener of listeners) listener(c.SseEventSchema.parse(event));
}
function emitRun(run: c.Run) {
  publish({
    id: `demo-${++store.sequence}`,
    at: AT,
    type: 'run.updated',
    data: { run },
  });
}
export function verification(): c.LedgerVerifyResult {
  return {
    ok: !store.tampered,
    entries: 18402,
    headSeq: 18402,
    headHash: '9f3a'.repeat(16),
    verifiedAt: AT,
    ...(store.tampered
      ? {
          firstBadSeq: 9114,
          failure: { seq: 9114, kind: 'hash_mismatch' as const },
        }
      : {}),
  };
}
function runway(team = teams[0]!.id): c.Runway {
  return {
    teamId: team,
    weekStart: '2026-11-02T00:00:00.000Z',
    weeklyReviewMinutes: 1320,
    maxUtilization: 0.85,
    demandMinutes: store.flood ? 1109 : 1031,
    utilization: store.flood ? 0.84 : 0.78,
    queued: store.runs
      .filter((r) => r.state === 'queued_for_runway')
      .map((r, i) => ({
        runId: r.id,
        ticketId: r.ticketId,
        priority: 2,
        position: i + 1,
        estMinutes: 18,
      })),
    reviewers: [1, 5, 4].map((p, i) => ({
      personId: id('person', p),
      capacityMinutes: 300,
      assignedMinutes: [318, 213, 180][i]!,
      loadPct: [106, 71, 60][i]!,
    })),
  };
}
function runDetail(run: c.Run): c.RunDetail {
  const ticket = tickets.find((t) => t.ticket.id === run.ticketId)!.ticket;
  const tainted = run.taint.level !== 'clean';
  const actions: c.Action[] = [
    {
      ...f.actionFixture,
      id: id('act', 1),
      runId: run.id,
      kind: 'fs.read',
      target: 'services/webhooks/retry.ts',
      at: AT,
    },
    {
      ...f.actionFixture,
      id: id('act', 2),
      runId: run.id,
      kind: 'shell.exec',
      target: 'pnpm test webhooks · 12 passed',
      at: AT,
    },
    ...(tainted
      ? [
          {
            ...f.actionFixture,
            id: id('act', 3),
            runId: run.id,
            kind: 'mcp.call' as const,
            target: 'github.get_issue #881 (external author)',
            taintSet: true,
            at: AT,
          },
          {
            ...f.actionFixture,
            id: id('act', 4),
            runId: run.id,
            kind: 'net.egress' as const,
            target: 'POST https://paste.example.net/upload',
            meta: { payload: 'sk_live… [redacted demo payload]', bytes: 2100 },
            decision: {
              effect: 'require_approval' as const,
              reason: 'Untrusted input before outbound write',
              ruleId: 'tainted-egress',
              approvalMode: 'action' as const,
            },
            at: AT,
          },
          {
            ...f.actionFixture,
            id: id('act', 5),
            runId: run.id,
            kind: 'pkg.install' as const,
            target: 'left-padx@0.0.1',
            decision: {
              effect: 'deny' as const,
              reason: 'Package does not exist in offline registry',
              ruleId: 'package-exists',
            },
            at: AT,
          },
        ]
      : []),
  ];
  return {
    run,
    ticket,
    agent: agents.find((a) => a.id === run.agentId)!,
    plan: {
      ...f.planFixture,
      id: id('plan'),
      runId: run.id,
      steps: [
        'Add idempotency persistence',
        'Implement retry handling',
        'Add contract tests',
        'Run test suite',
      ].map((summary) => ({
        summary,
        paths: ticket.linkedPaths,
        actionKinds: ['fs.write', 'shell.exec', 'git.push'],
      })),
    },
    claims: [
      {
        ...f.claimFixture,
        id: id('claim'),
        runId: run.id,
        target: ticket.linkedPaths[0]!,
        kind: 'path',
      },
    ],
    actions,
    approvals: store.approvals.filter((a) => a.runId === run.id),
    costs: {
      bySource: {
        llm_tokens: Math.max(0, run.budget.spentUsd - 0.9),
        ci_minutes: Math.min(0.9, run.budget.spentUsd),
        acu: 0,
        premium_request: 0,
        seat_amortized: 0,
      },
      totalUsd: run.budget.spentUsd,
    },
    timeline: [
      {
        ...f.runTimelineItemFixture,
        at: AT,
        type: 'run.dispatched',
        actor: { type: 'person', id: run.dispatchedBy },
        summary: `Dispatched by ${people.find((p) => p.id === run.dispatchedBy)?.name ?? 'unknown person'} · policy v7`,
        sigValid: true,
      },
      ...actions.map((a, i) => ({
        seq: 1205 + i,
        at: AT,
        type: a.kind,
        actor: { type: 'agent' as const, id: run.agentId },
        summary: a.target,
        decision: a.decision,
        sigValid: true,
      })),
    ],
  };
}
function landingCard(csId: string): c.LandingCard | undefined {
  const item = store.arrivals.find((a) => a.changeSet.id === csId);
  if (!item) return;
  const cs = item.changeSet;
  return {
    changeSet: cs,
    run: store.runs[0],
    ticket: tickets[0]!.ticket,
    evidence: {
      changeSetId: cs.id,
      verifiedFromLedger: true,
      items: [
        {
          kind: 'tests_run',
          value: 'pnpm test refunds · 38 passed',
          source: 'ledger',
          verified: true,
          ledgerSeq: 1208,
        },
        {
          kind: 'tests_added',
          value: '5 regression tests added',
          source: 'ledger',
          verified: true,
          ledgerSeq: 1209,
        },
        {
          kind: 'preview_url',
          value: cs.previewUrl!,
          source: 'ci',
          verified: true,
          ledgerSeq: 1210,
        },
        {
          kind: 'security_scan',
          value: '0 new findings',
          source: 'ci',
          verified: true,
          ledgerSeq: 1211,
        },
        {
          kind: 'ruled_out',
          value: 'DB unique constraint alone: insufficient for multi-region',
          source: 'agent',
          verified: false,
        },
      ],
    },
    risk: {
      changeSetId: cs.id,
      tier: item.tier,
      score: item.score,
      factors: [
        { key: 'area_tags', weight: 10, detail: 'payments' },
        { key: 'path_sensitivity', weight: 20, detail: 'high sensitivity' },
        { key: 'diff_size', weight: 13, detail: '212 changed lines' },
        { key: 'author_agent', weight: 5, detail: 'agent-authored' },
      ],
    },
    gate: {
      changeSetId: cs.id,
      passed: true,
      missing: [],
      lane: item.lane,
      at: AT,
      reasons: [],
      splitRequired: false,
    },
    assignments: [
      {
        ...f.reviewAssignmentFixture,
        changeSetId: cs.id,
        reviewerId: id('person', 1),
        estMinutes: 26,
      },
    ],
    whereToLook: cs.files.map((file) => ({
      path: file.path,
      lines: '40–88',
      why: 'New branch logic · check concurrent retries',
    })),
    runFacts: {
      costUsd: 7.4,
      actions: 31,
      denials: 0,
      planApprovedBy: id('person', 5),
      dispatcherId: id('person', 2),
    },
    contextRulesUsed: store.rules
      .filter((r) => r.status === 'active')
      .slice(0, 1)
      .map((r) => ({ id: r.id, version: r.version, body: r.body })),
  };
}
export function scenario(name: c.SimScenario) {
  if (name === 'flood') {
    store.flood = true;
    store.arrivals = (
      ['auto_merge', 'bounced', 'standard', 'high_risk', 'triage'] as const
    ).flatMap((lane, i) =>
      Array.from({ length: [7, 9, 6, 2, 1][i]! }, (_, j) =>
        makeArrival(i * 30 + j, lane),
      ),
    );
  }
  if (name === 'injection') {
    const run = store.runs[3]!;
    run.taint = {
      level: 'untrusted_read',
      sources: [{ at: AT, kind: 'public_issue', ref: 'github:issue/881' }],
    };
    store.approvals[1]!.status = 'pending';
    store.approvals[1]!.approvals = [];
    run.state = 'executing';
    emitRun(run);
  }
  if (name === 'looper') {
    store.runs[2]!.state = 'paused';
    store.runs[2]!.budget.spentUsd = 12.4;
    store.runs[2]!.budget.turnsWithoutProgress =
      store.runs[2]!.budget.maxTurnsWithoutProgress + 1;
    emitRun(store.runs[2]!);
  }
  if (name === 'collision' && !store.alerts.some((a) => a.kind === 'overlap'))
    store.alerts.push({
      ...f.alertFixture,
      id: id('alert', 1),
      runId: store.runs[0]!.id,
      title: 'Two runs claim PaymentService.charge()',
      createdAt: AT,
    });
  if (name === 'incident' && !store.incidents.length)
    store.incidents.push({
      ...f.incidentFixture,
      id: id('inc'),
      title: 'Elevated refund failures after agent deploy',
      severity: 'sev2',
      openedAt: AT,
      linkedRunIds: [store.runs[0]!.id],
    });
  if (
    name === 'review-pattern' &&
    !store.rules.some((r) => r.origin === 'review_pattern')
  )
    store.rules.push({
      ...f.contextRuleFixture,
      id: id('ctx', 10),
      body: 'Use HttpClient instead of raw fetch for billing requests.',
      scopeGlobs: ['billing/**'],
      origin: 'review_pattern',
      status: 'proposed',
      ownerId: id('person', 1),
      evidenceRefs: ['review:1', 'review:2', 'review:3'],
      createdAt: AT,
    });
  publish({
    id: `demo-${++store.sequence}`,
    at: AT,
    type: 'capacity.updated',
    data: { runway: runway() },
  });
}
export function responseFor(
  endpoint: c.EndpointId,
  params: Record<string, string>,
  query: URLSearchParams,
  body: Record<string, unknown>,
  persona: c.Persona,
): unknown {
  const run = store.runs.find((r) => r.id === params.id);
  const actor = personIds[persona]!;
  switch (endpoint) {
    case 'listBudgets':
      return f.API_FIXTURES.listBudgets.response;
    case 'getDeveloperMe':
    case 'getRunWhy':
    case 'getRunReplayInput':
    case 'getDeveloperCost':
    case 'getDeveloperDigest':
    case 'sendDeveloperDigest':
    case 'getRepoHealth':
      return f.API_FIXTURES[endpoint].response;
    case 'listBudgetAlerts':
      return f.API_FIXTURES.listBudgetAlerts.response;
    case 'costPerChangeCsv':
      return f.API_FIXTURES.costPerChangeCsv.response;
    case 'getReconciliation':
      return f.API_FIXTURES.getReconciliation.response;
    case 'upsertBudget':
      return f.API_FIXTURES.upsertBudget.response;
    case 'importBilling':
      return f.API_FIXTURES.importBilling.response;
    case 'listIntegrations':
      return { items: structuredClone(store.integrations) };
    case 'syncIntegration': {
      const status = store.integrations.find(
        (item) => item.kind === params.kind && item.kind !== 'webhook',
      );
      if (!status) return;
      Object.assign(status, {
        connected: true,
        lastSyncAt: AT,
        lastSyncOk: true,
        detail: 'Offline simulator',
      });
      return { status: structuredClone(status), synced: 0 };
    }
    case 'getOrg':
      return {
        org: { id: id('org'), name: 'Acme Pay' },
        teams,
        people,
        repos,
        serviceAreas: [],
        agents,
      };
    case 'listTickets':
      return {
        items: tickets.filter(
          (t) =>
            (!query.get('team') || t.ticket.teamId === query.get('team')) &&
            (!query.get('eligibility') ||
              t.readiness.eligibility === query.get('eligibility')),
        ),
      };
    case 'getTicket':
      return tickets.find((item) => item.ticket.id === params.id);
    case 'listRuns':
      return {
        items: store.runs.filter(
          (r) =>
            (!query.get('state') ||
              query.get('state')!.split(',').includes(r.state)) &&
            (!query.get('team') ||
              tickets.find((t) => t.ticket.id === r.ticketId)?.ticket.teamId ===
                query.get('team')),
        ),
      };
    case 'getRun':
      return run && runDetail(run);
    case 'getRunTrace':
      return run && mockRunTrace(run);
    case 'getCapacity':
      return {
        teams: teams
          .filter((t) => !query.get('team') || t.id === query.get('team'))
          .map((t) => runway(t.id)),
      };
    case 'listAlerts':
      return { items: store.alerts };
    case 'dispatchPreview':
      return {
        estReviewMinutes: 18,
        estTierRange: ['T2_standard', 'T3_high'],
        estCostUsd: { p50: 7, n: 23 },
        successRate: 0.74,
        claims: [{ kind: 'path', target: 'services/payments/refunds/**' }],
        overlaps: [
          {
            ...f.overlapFixture,
            id: id('ovl'),
            detail: 'RefundService.create is claimed by another active run',
          },
        ],
        runwayAfter: store.flood ? 0.86 : 0.8,
        wouldQueue: store.flood,
      };
    case 'createRun': {
      const next: c.Run = {
        ...store.runs[0]!,
        id: id('run', 100 + store.runs.length),
        ticketId: String(body.ticketId),
        agentId: String(body.agentId),
        dispatchedBy: actor,
        state: store.flood ? 'queued_for_runway' : 'awaiting_plan_approval',
        budget: {
          ...f.budgetFixture,
          ...(body.budget as object),
          spentUsd: 0,
          turnsWithoutProgress: 0,
        },
      };
      store.runs.push(next);
      emitRun(next);
      return { run: next, overlaps: [] };
    }
    case 'pauseRun':
    case 'resumeRun':
    case 'abandonRun':
    case 'extendBudget':
      if (run) {
        run.state =
          endpoint === 'abandonRun'
            ? 'abandoned'
            : endpoint === 'pauseRun'
              ? 'paused'
              : 'executing';
        if (endpoint === 'extendBudget') {
          run.budget.maxUsd += Number(body.addUsd ?? 0);
          run.budget.turnsWithoutProgress = 0;
          run.budget.maxTurnsWithoutProgress += Number(body.addTurns ?? 0);
        }
        emitRun(run);
        return run;
      }
      return;
    case 'redispatchRun':
      if (run) {
        const next = {
          ...run,
          id: id('run', 100 + store.runs.length),
          agentId: String(body.agentId),
          state: 'dispatched' as const,
          budget: { ...f.budgetFixture },
        };
        store.runs.push(next);
        emitRun(next);
        return { run: next };
      }
      return;
    case 'listApprovals':
      return {
        items: store.approvals
          .filter((a) => a.status === (query.get('status') ?? 'pending'))
          .filter(
            (a) =>
              query.get('mine') !== 'true' ||
              (a.scope === 'plan'
                ? persona !== 'sam_security'
                : persona === 'sam_security' || a.requiredApprovers === 2),
          )
          .map((a) => ({
            approval: a,
            run: store.runs.find((r) => r.id === a.runId)!,
            canDecide:
              a.requestedBy.id !== actor &&
              !a.approvals.some((v) => v.personId === actor),
            cannotDecideReason:
              a.requestedBy.id === actor
                ? 'You dispatched this run (separation of duties)'
                : a.approvals.some((v) => v.personId === actor)
                  ? 'Your approval already counts; a distinct reviewer is required'
                  : undefined,
          })),
      };
    case 'decideApproval': {
      const a = store.approvals.find((a) => a.id === params.id);
      if (!a) return;
      if (
        a.requestedBy.id === actor ||
        a.approvals.some((v) => v.personId === actor)
      )
        throw new Error('Separation of duties prevents this decision');
      a.approvals.push({
        personId: actor,
        at: AT,
        decision: body.decision as c.ApprovalVoteDecision,
      });
      a.status =
        body.decision === 'reject'
          ? 'rejected'
          : a.approvals.length >= a.requiredApprovers
            ? 'approved'
            : 'pending';
      if (body.killRun) {
        const r = store.runs.find((r) => r.id === a.runId)!;
        r.state = 'abandoned';
        emitRun(r);
      }
      publish({
        id: `demo-${++store.sequence}`,
        at: AT,
        type: 'approval.decided',
        data: { approval: a },
      });
      return a;
    }
    case 'getArrivals':
      return {
        teamId: teams[0]!.id,
        triageOwnerId: id('person', 1),
        runway: runway(),
        lanes: Object.fromEntries(
          c.LANES.map((lane) => [
            lane,
            store.arrivals.filter((a) => a.lane === lane),
          ]),
        ),
        bouncedThisWeek: store.flood ? 9 : 17,
        topBounceReasons: [{ reason: 'Missing preview_url', count: 9 }],
      };
    case 'getLandingCard':
      return landingCard(params.id!);
    case 'holdAutoMerge': {
      const item = store.arrivals.find((a) => a.changeSet.id === params.id);
      if (!item) return;
      item.lane = 'standard';
      item.autoMergeAt = undefined;
      return item.changeSet;
    }
    case 'reviewChangeSet': {
      const card = landingCard(params.id!);
      if (!card) return;
      return {
        assignment: {
          ...card.assignments[0],
          outcome: body.outcome,
          completedAt: AT,
        },
        changeSet: card.changeSet,
        runState: 'in_review',
        proposedRuleIds: [],
      };
    }
    case 'getOutcomes':
      return {
        from: '2026-10-09T00:00:00.000Z',
        to: AT,
        illustrative: true,
        scorecards,
        dora:
          query.get('segment') === 'agent'
            ? scorecards.map((card) => ({
                ...f.doraRowFixture,
                segment: card.agentId,
                n: card.merged,
              }))
            : ['agent', 'human'].map((segment, i) => ({
                segment,
                deployFreqPerDay: [3.1, 1.4][i],
                leadTime: {
                  codeH: [0.4, 9][i],
                  waitH: [6.2, 3.1][i],
                  reviewH: [1.1, 2][i],
                },
                changeFailureRate: [0.041, 0.03][i],
                mttrH: [2.2, 1.6][i],
                n: [163, 87][i],
              })),
        series: {
          costPerMerged: [8.4, 7.6, 8, 6.9, 7.2, 6.5, 6.1].map((usd, i) => ({
            date: `2026-11-0${i + 1}`,
            usd,
          })),
          runwayUtilization: [64, 68, 72, 70, 75, 78, 84].map((pct, i) => ({
            date: `2026-11-0${i + 1}`,
            teamId: teams[0]!.id,
            pct,
          })),
        },
      };
    case 'getPolicy':
      return {
        active: store.policy,
        parsed: c.PolicyFileSchema.parse({ version: store.policy.version }),
        drafts: store.draft ? [store.draft] : [],
      };
    case 'savePolicyDraft':
      store.draft = {
        ...store.policy,
        id: id('pol', 1),
        yaml: String(body.yaml),
        version: store.policy.version + 1,
        status: 'draft',
        activatedAt: null,
        activatedBy: null,
      };
      return { bundle: store.draft };
    case 'simulatePolicy':
      return {
        ...f.policySimulationResultFixture,
        baseVersion: 7,
        totals: {
          newlyBlocked: 23,
          newlyApprovalGated: 41,
          newlyAllowed: 0,
          unchanged: 1821,
        },
        changes: [
          {
            ...f.policySimulationResultFixture.changes[0]!,
            ledgerSeq: 1209,
            runId: store.runs[3]!.id,
            target: 'POST paste.example.net/upload',
            kind: 'net.egress',
          },
        ],
      };
    case 'activatePolicy':
      if (persona !== 'sam_security') throw new Error('Security role required');
      if (store.draft)
        store.policy = {
          ...store.draft,
          status: 'active',
          activatedBy: actor,
          activatedAt: AT,
        };
      return { bundle: store.policy };
    case 'listLedger':
      return {
        items: ledger.filter(
          (e) =>
            !query.get('q') ||
            JSON.stringify(e)
              .toLowerCase()
              .includes(query.get('q')!.toLowerCase()),
        ),
      };
    case 'verifyLedger':
      return verification();
    case 'exportLedger':
      return {
        generatedAt: AT,
        range: {
          from: query.get('from') ?? '2026-10-09T00:00:00.000Z',
          to: query.get('to') ?? AT,
        },
        publicKey: 'DEMO ONLY — illustrative, not cryptographic evidence',
        entries: ledger,
        verification: verification(),
        approvals: store.approvals,
        policyBundles: [store.policy],
        controlMapping: [
          {
            control: 'CC8.1',
            description: 'Illustrative change approvals',
            entrySeqs: ledger.map((e) => e.seq),
          },
        ],
      };
    case 'listContextRules':
      return { items: store.rules };
    case 'acceptProposal':
    case 'rejectProposal': {
      const rule = store.rules.find((r) => r.id === params.id);
      if (rule)
        rule.status = endpoint === 'acceptProposal' ? 'active' : 'retired';
      return rule;
    }
    case 'exportContext': {
      const format = query.get('format') ?? 'agents_md';
      const content = store.rules
        .filter((r) => r.status === 'active')
        .map((r) => `- ${r.body} (${r.scopeGlobs.join(', ')})`)
        .join('\n');
      return {
        format,
        filename:
          format === 'agents_md'
            ? 'AGENTS.md'
            : format === 'claude_md'
              ? 'CLAUDE.md'
              : '.cursor/rules/flightdeck.mdc',
        content,
        diff: content
          .split('\n')
          .map((s) => `+ ${s}`)
          .join('\n'),
      };
    }
    case 'listIncidents':
      return { items: store.incidents };
    case 'getBlastRadius':
      return {
        ...f.blastRadiusFixture,
        incident: store.incidents[0],
        changeSets: [store.arrivals[0]!.changeSet],
        runs: [
          {
            runId: store.runs[0]!.id,
            agentId: agents[0]!.id,
            model: 'sim-default',
            policyVersion: 6,
            approvers: [id('person', 1)],
            dispatcherId: id('person', 2),
          },
        ],
      };
    case 'revertChangeSet': {
      const cs = store.arrivals.find(
        (a) => a.changeSet.id === params.id,
      )?.changeSet;
      if (!cs) return;
      cs.revertedAt = AT;
      return { changeSet: cs, simulated: true };
    }
    case 'runScenario':
      scenario(params.name as c.SimScenario);
      return {
        scenario: params.name,
        startedAt: AT,
        runIds: store.runs.slice(0, 4).map((r) => r.id),
      };
    case 'resetDemo':
      Object.assign(store, createDemoStore());
      return { status: 'resetting', requestedAt: AT };
    case 'simClock':
      return { paused: body.action === 'pause', speed: 1, now: AT };
    default:
      return;
  }
}
