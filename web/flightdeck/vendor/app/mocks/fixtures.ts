import * as c from '@flightdeck/contracts';
import * as f from '@flightdeck/contracts/fixtures';

export const AT = '2026-11-08T14:06:00.000Z';
export function id<P extends c.IdPrefix>(prefix: P, n = 0) {
  return c.newId(prefix, { now: 1794146400000 + n, random: () => 0.42 });
}
export const personIds: Record<c.Persona, string> = {
  maya_em: id('person', 0),
  dev_reviewer: id('person', 1),
  priya_dev: id('person', 2),
  sam_security: id('person', 3),
  lee_platform: id('person', 4),
  finn_finops: id('person', 6),
  dana_devops: id('person', 7),
};
export const teams = ['Payments', 'Platform', 'Growth'].map((name, i) => ({
  ...f.teamFixture,
  id: id('team', i),
  name,
  weeklyReviewMinutes: [1320, 900, 600][i]!,
  orgId: id('org'),
  triageRotation: [id('person', 1)],
}));
export const people = [
  'Maya',
  'Dev',
  'Priya',
  'Sam',
  'Lee',
  'Ana',
  'Finn',
  'Dana',
].map((name, i) => ({
  ...f.personFixture,
  id: id('person', i),
  teamId: teams[0]!.id,
  name,
  handle: name.toLowerCase(),
  roles: [
    (
      [
        'em',
        'reviewer',
        'dev',
        'security',
        'platform',
        'reviewer',
        'finops',
        'devops',
      ] as const
    )[i]!,
  ],
}));
export const agents: c.Agent[] = [
  'Devin',
  'Claude Code',
  'Codex',
  'Cursor',
  'Claude Code · careful',
].map((name, i) => ({
  ...f.agentFixture,
  id: id('agent', i),
  name,
  vendor: (['devin', 'claude_code', 'codex', 'cursor', 'claude_code'] as const)[
    i
  ]!,
  defaultModel: 'sim-default',
  identity: { principal: `sim:${i}` },
  autonomyLevel: 2,
}));
export const repos = ['payments-api', 'web-app', 'infra', 'shared-libs'].map(
  (name, i) => ({ ...f.repoFixture, id: id('repo', i), name }),
);
const titles = [
  'Add idempotency key to refunds API',
  'Fix flaky date test in reports',
  'Investigate slowness in checkout',
  'Handle webhook retries',
  'Add checkout loading skeleton',
  'Rotate webhook signing keys',
  'Fix currency rounding in billing',
  'Document incident response playbook',
];
export const tickets: c.TicketWithReadiness[] = titles.map((title, i) => ({
  ticket: {
    ...f.ticketFixture,
    id: id('tkt', i),
    externalKey: `ENG-${[142, 151, 160, 147, 153, 155, 158, 162][i]}`,
    title,
    body:
      i === 0
        ? 'Refund requests retried by clients must not double-refund.'
        : title,
    teamId: teams[i === 4 ? 2 : 0]!.id,
    linkedPaths: [
      i === 0 ? 'services/payments/refunds/**' : 'services/webhooks/**',
    ],
    acceptanceCriteria:
      i === 2
        ? []
        : [
            'Duplicate key returns the original refund',
            'Key TTL is 24 hours',
            'Return 409 on payload mismatch',
          ],
    labels: i === 0 ? ['payments', 'api'] : ['maintenance'],
  },
  readiness: {
    ...f.readinessFixture,
    ticketId: id('tkt', i),
    score: [82, 91, 31, 88, 94, 76, 85, 97][i]!,
    eligibility:
      i === 2
        ? 'human_only'
        : i === 0
          ? 'agent_with_plan_approval'
          : 'agent_ok',
    checks: c.READINESS_CHECK_KEYS.map((key, j) => ({
      key,
      weight: 15,
      passed: i !== 2 || j === 6,
      hint: [
        'Add acceptance criteria',
        'Scope the affected paths',
        'Include a test plan',
        'Keep the change small',
        'Sensitive area needs a plan',
        'Replace ambiguous “investigate”',
        'Owner is reachable',
      ][j]!,
    })),
    reasons:
      i === 2
        ? [
            'No acceptance criteria',
            'Ambiguous: investigate',
            'Missing scoped paths',
          ]
        : [],
    computedAt: AT,
  },
  estReviewMinutes: [18, 4, 0, 14, 7, 26, 12, 3][i]!,
}));
export function makeRuns(): c.Run[] {
  return Array.from({ length: 12 }, (_, i) => ({
    ...f.runFixture,
    id: id('run', i),
    ticketId: tickets[i % tickets.length]!.ticket.id,
    agentId: agents[i === 3 ? 1 : i % 5]!.id,
    dispatchedBy: id('person', 2),
    state: (
      [
        'awaiting_plan_approval',
        'executing',
        'paused',
        'executing',
        'landing',
        'executing',
        'queued_for_runway',
        'in_review',
        'executing',
        'auto_merge_pending',
        'executing',
        'queued_for_runway',
      ] as const
    )[i]!,
    model: 'sim-default',
    riskTier: i === 0 ? 'T3_high' : 'T2_standard',
    budget: {
      maxUsd: 15,
      spentUsd: i === 2 ? 12.4 : 4.1 + i / 10,
      maxTurnsWithoutProgress: 8,
      turnsWithoutProgress: i === 2 ? 9 : 2,
    },
    taint: {
      level: i === 3 ? 'untrusted_read' : 'clean',
      sources:
        i === 3
          ? [
              {
                at: AT,
                kind: 'public_issue',
                ref: 'github:issue/881 · external author',
              },
            ]
          : [],
    },
    createdAt: AT,
    updatedAt: AT,
  }));
}
export function makeApprovals(runs: c.Run[]): c.Approval[] {
  return [0, 3, 5].map((r, i) => ({
    ...f.approvalFixture,
    id: id('apr', i),
    runId: runs[r]!.id,
    requestedBy: { type: 'person', id: id('person', 2) },
    scope: i === 0 ? 'plan' : 'action',
    subjectId: id(i === 0 ? 'plan' : 'act', i),
    reason: [
      'Refunds idempotency · 4-step plan in payments/refunds/**',
      'POST paste.example.net/upload · tainted run · payload contains sk_live… (redacted)',
      'Production migration: drop column legacy_ref',
    ][i]!,
    requiredApprovers: i === 2 ? 2 : 1,
    approvals:
      i === 2
        ? [{ personId: id('person', 4), at: AT, decision: 'approve' }]
        : [],
    createdAt: AT,
  }));
}
export function makeArrival(n: number, lane: c.Lane): c.ArrivalItem {
  const title = [
    'Bump ESLint config',
    'Retry jitter for webhooks',
    titles[0]!,
    'Legacy migration utility',
    'Add billing preview',
  ][n % 5]!;
  const csId = id('cs', n);
  return {
    changeSet: {
      ...f.changeSetFixture,
      id: csId,
      runId: id('run', n % 12),
      repoId: repos[0]!.id,
      prNumber: 418 + n,
      title,
      authorId: agents[n % 5]!.id,
      files: [
        {
          path: 'services/payments/refunds/handler.ts',
          additions: 184,
          deletions: 28,
        },
        {
          path: 'migrations/2026_11_add_idem_key.sql',
          additions: 12,
          deletions: 0,
        },
      ],
      previewUrl: `/preview/${id('run', n % 12)}`,
      createdAt: AT,
    },
    runId: id('run', n % 12),
    agentId: agents[n % 5]!.id,
    tier:
      lane === 'high_risk'
        ? 'T3_high'
        : lane === 'auto_merge'
          ? 'T0_trivial'
          : 'T2_standard',
    score: lane === 'high_risk' ? 64 : 28,
    lane,
    estMinutes: lane === 'high_risk' ? 26 : 14,
    assignees: lane === 'triage' ? [] : [id('person', 1)],
    autoMergeAt: lane === 'auto_merge' ? '2026-11-08T14:36:00.000Z' : undefined,
    tainted: false,
  };
}
export const policyYaml = `version: 7
defaults:
  egress: deny
  secrets: deny
  packages:
    allow: registry_snapshot
    minAgeDays: 14

rules:
  - id: tainted-egress
    match:
      kind: net.egress
      taint: untrusted_read
      method: POST
    effect: require_approval
    mode: action
    reason: Untrusted input before outbound write

  - id: allow-tests
    match:
      kind: shell.exec
      target: "pnpm test*"
    effect: allow
`;
export const policy: c.PolicyBundle = {
  ...f.policyBundleFixture,
  id: id('pol'),
  version: 7,
  yaml: policyYaml,
  status: 'active',
  activatedBy: id('person', 3),
  activatedAt: AT,
};
export function makeRules(): c.ContextRule[] {
  return [
    'Use MoneyAmount, never a raw number, for monetary values.',
    'All payment mutations must include an idempotency key.',
    'Use structured logging. Never log tokens or card details.',
  ].map((body, i) => ({
    ...f.contextRuleFixture,
    id: id('ctx', i),
    body,
    scopeGlobs: [i === 2 ? '**' : 'services/payments/**'],
    ownerId: id('person', i === 2 ? 3 : 1),
    status: 'active',
    origin: 'manual',
    version: i + 1,
    usageCount: 37 - i * 9,
    lastReviewedAt: AT,
    createdAt: AT,
  }));
}
export const ledger: c.LedgerEntry[] = [
  'run.dispatched',
  'plan.submitted',
  'plan.approved',
  'action.reported',
  'taint.set',
  'action.decided',
  'approval.requested',
  'gate.evaluated',
].map((type, i) => ({
  ...f.ledgerEntryFixture,
  seq: 1204 + i,
  type,
  at: AT,
  actor: { type: 'agent', id: agents[1]!.id },
  subject: { type: 'run', id: id('run', 3) },
  payload: {
    target:
      i === 5 ? 'POST paste.example.net/upload' : 'services/webhooks/retry.ts',
    effect: i === 5 ? 'require_approval' : 'allow',
  },
  policyVersion: 7,
}));
export const scorecards: c.AgentScorecard[] = agents.map((a, i) => ({
  agentId: a.id,
  runs: [64, 58, 31, 42, 48][i]!,
  merged: [41, 44, 12, 29, 36][i]!,
  acceptRate: [0.64, 0.76, 0.39, 0.69, 0.75][i]!,
  usdPerMerged: [6.8, 5.2, 9.9, 4.8, 5.4][i]!,
  reviewMinPerMerged: [9.1, 7, 13.4, 8.2, 6.8][i]!,
  revertRate: [0.024, 0.011, 0.083, 0.02, 0.01][i]!,
  bounceRate: [0.18, 0.12, 0.35, 0.14, 0.1][i]!,
  n: [64, 58, 31, 42, 48][i]!,
}));
