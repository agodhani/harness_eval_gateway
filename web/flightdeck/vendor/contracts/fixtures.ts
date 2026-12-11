import * as c from './index';
import { BUDGET_API_FIXTURES } from './budget-fixtures';
import {
  repoContextPackFixture,
  wasteFindingFixture,
} from './efficiency-fixtures';
import { telemetryApiFixtures } from './telemetry-fixtures';
import type { z } from 'zod';

export const FIXTURE_AT = '2025-01-06T12:00:00.000Z';
export const FIXTURE_IDS = {
  org: c.newId('org', { now: 1736164800000, random: () => 0.5 }),
  team: c.newId('team', { now: 1736164800000, random: () => 0.5 }),
  person: c.newId('person', { now: 1736164800000, random: () => 0.5 }),
  repo: c.newId('repo', { now: 1736164800000, random: () => 0.5 }),
  area: c.newId('area', { now: 1736164800000, random: () => 0.5 }),
  agent: c.newId('agent', { now: 1736164800000, random: () => 0.5 }),
  ticket: c.newId('tkt', { now: 1736164800000, random: () => 0.5 }),
  run: c.newId('run', { now: 1736164800000, random: () => 0.5 }),
  plan: c.newId('plan', { now: 1736164800000, random: () => 0.5 }),
  claim: c.newId('claim', { now: 1736164800000, random: () => 0.5 }),
  overlap: c.newId('ovl', { now: 1736164800000, random: () => 0.5 }),
  action: c.newId('act', { now: 1736164800000, random: () => 0.5 }),
  approval: c.newId('apr', { now: 1736164800000, random: () => 0.5 }),
  cost: c.newId('cost', { now: 1736164800000, random: () => 0.5 }),
  progress: c.newId('prog', { now: 1736164800000, random: () => 0.5 }),
  changeSet: c.newId('cs', { now: 1736164800000, random: () => 0.5 }),
  assignment: c.newId('rev', { now: 1736164800000, random: () => 0.5 }),
  comment: c.newId('cmt', { now: 1736164800000, random: () => 0.5 }),
  deploy: c.newId('dep', { now: 1736164800000, random: () => 0.5 }),
  incident: c.newId('inc', { now: 1736164800000, random: () => 0.5 }),
  context: c.newId('ctx', { now: 1736164800000, random: () => 0.5 }),
  policy: c.newId('pol', { now: 1736164800000, random: () => 0.5 }),
  alert: c.newId('alert', { now: 1736164800000, random: () => 0.5 }),
};
const id = FIXTURE_IDS;
const at = FIXTURE_AT;

export const orgFixture = { id: id.org, name: 'Acme' } satisfies c.Org;
export const teamFixture = {
  id: id.team,
  orgId: id.org,
  name: 'Platform',
  weeklyReviewMinutes: 600,
  triageRotation: [id.person],
} satisfies c.Team;
export const personFixture = {
  id: id.person,
  teamId: id.team,
  name: 'Priya',
  handle: 'priya',
  roles: ['dev'],
  reviewMinutesPerWeek: 120,
} satisfies c.Person;
export const repoFixture = {
  id: id.repo,
  name: 'storefront',
  defaultBranch: 'main',
} satisfies c.Repo;
export const serviceAreaFixture = {
  id: id.area,
  repoId: id.repo,
  name: 'Catalog',
  pathGlobs: ['src/catalog/**'],
  sensitivity: 'low',
  tags: [],
  ownerTeamId: id.team,
  ownerIds: [id.person],
  hasRollback: true,
  hasFeatureFlags: true,
  testCoverage: 0.85,
} satisfies c.ServiceArea;
export const agentFixture = {
  id: id.agent,
  name: 'Coder',
  vendor: 'internal',
  kind: 'coding',
  identity: { principal: 'coder' },
  defaultModel: 'sim',
  autonomyLevel: 2,
  enabled: true,
} satisfies c.Agent;
export const ticketFixture = {
  id: id.ticket,
  externalKey: 'ENG-142',
  source: 'seed',
  title: 'Add catalog filter',
  body: 'Filter by category',
  acceptanceCriteria: ['Filters results', 'Tests pass'],
  labels: [],
  teamId: id.team,
  linkedPaths: ['src/catalog/filter.ts'],
  priority: 2,
} satisfies c.Ticket;
export const readinessCheckFixture = {
  key: 'has_acceptance_criteria',
  passed: true,
  weight: 25,
  hint: 'Add acceptance criteria',
} satisfies c.ReadinessCheck;
export const readinessFixture = {
  ticketId: id.ticket,
  score: 90,
  checks: [readinessCheckFixture],
  eligibility: 'agent_ok',
  reasons: [],
  computedAt: at,
} satisfies c.Readiness;
export const taintSourceFixture = {
  at,
  kind: 'web',
  ref: 'https://example.com',
} satisfies c.TaintSource;
export const taintFixture = { level: 'clean', sources: [] } satisfies c.Taint;
export const budgetFixture = {
  maxUsd: 15,
  spentUsd: 0,
  maxTurnsWithoutProgress: 8,
  turnsWithoutProgress: 0,
} satisfies c.Budget;
export const runFixture = {
  id: id.run,
  ticketId: id.ticket,
  agentId: id.agent,
  dispatchedBy: id.person,
  model: 'sim',
  state: 'preflight',
  taint: taintFixture,
  budget: budgetFixture,
  createdAt: at,
  updatedAt: at,
} satisfies c.Run;
export const planStepFixture = {
  summary: 'Implement filter',
  paths: ['src/catalog/filter.ts'],
  actionKinds: ['fs.write'],
} satisfies c.PlanStep;
export const planFixture = {
  id: id.plan,
  runId: id.run,
  steps: [planStepFixture],
  submittedAt: at,
} satisfies c.Plan;
export const claimFixture = {
  id: id.claim,
  runId: id.run,
  kind: 'ticket',
  target: id.ticket,
  active: true,
  createdAt: at,
} satisfies c.Claim;
export const overlapFixture = {
  id: id.overlap,
  claimA: id.claim,
  claimB: c.newId('claim', { now: 1736164800001, random: () => 0.5 }),
  kind: 'path',
  severity: 'warn',
  createdAt: at,
} satisfies c.Overlap;
export const decisionFixture = {
  effect: 'allow',
  reason: 'Inside claimed paths',
  ruleId: 'default:claimed_paths',
} satisfies c.Decision;
export const actionResultFixture = {
  status: 'ok',
  exitCode: 0,
  testsPassed: 1,
  testsFailed: 0,
} satisfies c.ActionResult;
export const actionFixture = {
  id: id.action,
  runId: id.run,
  kind: 'fs.write',
  target: 'src/catalog/filter.ts',
  meta: {},
  decision: decisionFixture,
  at,
  taintSet: false,
  result: actionResultFixture,
} satisfies c.Action;
export const actorFixture = { type: 'person', id: id.person } satisfies c.Actor;
export const approvalVoteFixture = {
  personId: id.person,
  at,
  decision: 'approve',
} satisfies c.ApprovalVote;
export const approvalFixture = {
  id: id.approval,
  runId: id.run,
  scope: 'plan',
  subjectId: id.plan,
  requiredApprovers: 1,
  approvals: [],
  status: 'pending',
  createdAt: at,
  reason: 'Sensitive plan',
  requestedBy: actorFixture,
} satisfies c.Approval;
export const taintedEgressApprovalFixture = {
  ...approvalFixture,
  scope: 'action',
  subjectId: id.action,
  requiredApprovers: 2,
  requiresSecurity: true,
  reason: 'Tainted outbound action requires security review',
  requestedBy: { type: 'agent', id: id.agent },
} satisfies c.Approval;
export const costEventFixture = {
  id: id.cost,
  runId: id.run,
  source: 'llm_tokens',
  rawUnits: 1000,
  rawUnit: 'tokens',
  usd: 0.01,
  at,
  vendor: 'internal',
} satisfies c.CostEvent;
export const progressEventFixture = {
  id: id.progress,
  runId: id.run,
  kind: 'test_passed',
  at,
} satisfies c.ProgressEvent;
export const diffHunkFixture = {
  header: '@@ -1,2 +1,3 @@',
  lines: [' export const filter = [];', '+export const sorted = true;'],
} satisfies c.DiffHunk;
export const changedFileFixture = {
  path: 'src/catalog/filter.ts',
  additions: 20,
  deletions: 0,
} satisfies c.ChangedFile;
export const addedDependencyFixture = {
  name: 'example',
  version: '1.0.0',
  ageDays: 100,
  exists: true,
} satisfies c.AddedDependency;
export const changeSetFixture = {
  id: id.changeSet,
  runId: id.run,
  repoId: id.repo,
  branch: 'agent/filter',
  files: [changedFileFixture],
  touchesCi: false,
  depsAdded: [],
  title: 'Add catalog filter',
  authorType: 'agent',
  authorId: id.agent,
  ciStatus: 'green',
  createdAt: at,
} satisfies c.ChangeSet;
export const evidenceItemFixture = {
  kind: 'tests_run',
  value: 'vitest: 1 passed',
  source: 'ledger',
  verified: true,
  ledgerSeq: 1,
} satisfies c.EvidenceItem;
export const evidenceFixture = {
  changeSetId: id.changeSet,
  items: [evidenceItemFixture],
  verifiedFromLedger: true,
} satisfies c.Evidence;
export const riskFactorFixture = {
  key: 'diff_size',
  weight: 5,
  detail: '20 lines',
} satisfies c.RiskFactor;
export const riskAssessmentFixture = {
  changeSetId: id.changeSet,
  tier: 'T0_trivial',
  score: 5,
  factors: [riskFactorFixture],
} satisfies c.RiskAssessment;
export const gateResultFixture = {
  changeSetId: id.changeSet,
  passed: true,
  missing: [],
  lane: 'auto_merge',
  at,
  reasons: [],
  splitRequired: false,
} satisfies c.GateResult;
export const reviewAssignmentFixture = {
  id: id.assignment,
  changeSetId: id.changeSet,
  reviewerId: id.person,
  estMinutes: 10,
  assignedAt: at,
} satisfies c.ReviewAssignment;
export const reviewCommentFixture = {
  id: id.comment,
  changeSetId: id.changeSet,
  reviewerId: id.person,
  body: 'Please add a test',
  category: 'missing_test',
  at,
} satisfies c.ReviewComment;
export const deployFixture = {
  id: id.deploy,
  changeSetIds: [id.changeSet],
  env: 'staging',
  at,
  progressive: true,
  status: 'succeeded',
} satisfies c.Deploy;
export const incidentFixture = {
  id: id.incident,
  deployId: id.deploy,
  severity: 'sev3',
  title: 'Filter regression',
  openedAt: at,
  linkedRunIds: [id.run],
} satisfies c.Incident;
export const contextRuleFixture = {
  id: id.context,
  scopeGlobs: ['src/catalog/**'],
  body: 'Always test filters',
  ownerId: id.person,
  status: 'proposed',
  origin: 'review_pattern',
  evidenceRefs: [id.comment],
  lastReviewedAt: null,
  version: 1,
  usageCount: 0,
  createdAt: at,
} satisfies c.ContextRule;
export const policyBundleFixture = {
  id: id.policy,
  version: 1,
  yaml: 'version: 1',
  sha256: 'a'.repeat(64),
  activatedBy: null,
  activatedAt: null,
  status: 'draft',
} satisfies c.PolicyBundle;
export const ledgerSubjectFixture = {
  type: 'run',
  id: id.run,
} satisfies c.LedgerSubject;
export const ledgerEntryFixture = {
  seq: 1,
  at,
  actor: actorFixture,
  type: 'run.created',
  subject: ledgerSubjectFixture,
  payload: { state: 'preflight' },
  policyVersion: 1,
  prevHash: c.GENESIS_PREV_HASH,
  hash: 'a'.repeat(64),
  sig: 'c2lnbmF0dXJl',
} satisfies c.LedgerEntry;
export const runTimelineItemFixture = {
  seq: 1,
  at,
  type: 'run.created',
  actor: actorFixture,
  summary: 'Run created',
} satisfies c.RunTimelineItem;
export const actionProtocolViolationFixture = {
  ...ledgerEntryFixture,
  type: 'action.protocol_violation',
  payload: {
    reason: 'Action report requires an authorized preflight actionId',
    kind: 'fs.read',
    target: 'public issue #42',
    resultStatus: 'skipped',
  },
} satisfies c.LedgerEntry;
export const alertFixture = {
  id: id.alert,
  kind: 'overlap',
  severity: 'warn',
  title: 'Shared catalog path',
  runId: id.run,
  subjectRef: ledgerSubjectFixture,
  createdAt: at,
} satisfies c.Alert;
export const runwayQueuedItemFixture = {
  runId: id.run,
  ticketId: id.ticket,
  priority: 2,
  position: 1,
  estMinutes: 10,
} satisfies c.RunwayQueuedItem;
export const runwayReviewerFixture = {
  personId: id.person,
  capacityMinutes: 120,
  assignedMinutes: 60,
  loadPct: 50,
} satisfies c.RunwayReviewer;
export const runwayFixture = {
  teamId: id.team,
  weekStart: at,
  weeklyReviewMinutes: 600,
  maxUtilization: 0.85,
  demandMinutes: 60,
  utilization: 0.1,
  queued: [runwayQueuedItemFixture],
  reviewers: [runwayReviewerFixture],
} satisfies c.Runway;
export const policyFileFixture = c.PolicyFileSchema.parse({ version: 1 });
export const ruleMatchFixture = c.RuleMatchSchema.parse({ kind: 'fs.read' });
export const policyRuleFixture = {
  id: 'read',
  match: ruleMatchFixture,
  effect: 'allow',
} satisfies c.PolicyRule;
export const landingTierFixture = policyFileFixture.landing.tiers.T0_trivial;
export const readinessWeightsFixture = policyFileFixture.readiness.weights;

export const ENTITY_FIXTURES = {
  Org: orgFixture,
  Team: teamFixture,
  Person: personFixture,
  Repo: repoFixture,
  ServiceArea: serviceAreaFixture,
  Agent: agentFixture,
  Ticket: ticketFixture,
  ReadinessCheck: readinessCheckFixture,
  Readiness: readinessFixture,
  TaintSource: taintSourceFixture,
  Taint: taintFixture,
  Budget: budgetFixture,
  Run: runFixture,
  PlanStep: planStepFixture,
  Plan: planFixture,
  Claim: claimFixture,
  Overlap: overlapFixture,
  Decision: decisionFixture,
  ActionResult: actionResultFixture,
  Action: actionFixture,
  Actor: actorFixture,
  ApprovalVote: approvalVoteFixture,
  Approval: approvalFixture,
  CostEvent: costEventFixture,
  ProgressEvent: progressEventFixture,
  DiffHunk: diffHunkFixture,
  ChangedFile: changedFileFixture,
  AddedDependency: addedDependencyFixture,
  ChangeSet: changeSetFixture,
  EvidenceItem: evidenceItemFixture,
  Evidence: evidenceFixture,
  RiskFactor: riskFactorFixture,
  RiskAssessment: riskAssessmentFixture,
  GateResult: gateResultFixture,
  ReviewAssignment: reviewAssignmentFixture,
  ReviewComment: reviewCommentFixture,
  Deploy: deployFixture,
  Incident: incidentFixture,
  ContextRule: contextRuleFixture,
  PolicyBundle: policyBundleFixture,
  LedgerSubject: ledgerSubjectFixture,
  LedgerEntry: ledgerEntryFixture,
  RunTimelineItem: runTimelineItemFixture,
  Alert: alertFixture,
  RunwayQueuedItem: runwayQueuedItemFixture,
  RunwayReviewer: runwayReviewerFixture,
  Runway: runwayFixture,
};

export const ticketWithReadinessFixture = {
  ticket: ticketFixture,
  readiness: readinessFixture,
} satisfies c.TicketWithReadiness;
export const runDetailFixture = {
  run: runFixture,
  ticket: ticketFixture,
  agent: agentFixture,
  plan: planFixture,
  claims: [claimFixture],
  actions: [actionFixture],
  approvals: [approvalFixture],
  costs: {
    bySource: {
      llm_tokens: 0.01,
      acu: 0,
      premium_request: 0,
      ci_minutes: 0,
      seat_amortized: 0,
    },
    totalUsd: 0.01,
  },
  timeline: [runTimelineItemFixture],
} satisfies c.RunDetail;
export const approvalViewFixture = {
  approval: approvalFixture,
  run: runFixture,
  canDecide: true,
} satisfies c.ApprovalView;
export const arrivalItemFixture = {
  changeSet: changeSetFixture,
  runId: id.run,
  agentId: id.agent,
  tier: 'T0_trivial',
  score: 5,
  lane: 'auto_merge',
  estMinutes: 10,
  assignees: [id.person],
  tainted: false,
} satisfies c.ArrivalItem;
export const landingCardFixture = {
  changeSet: changeSetFixture,
  run: runFixture,
  ticket: ticketFixture,
  evidence: evidenceFixture,
  risk: riskAssessmentFixture,
  gate: gateResultFixture,
  assignments: [reviewAssignmentFixture],
  whereToLook: [
    {
      path: changedFileFixture.path,
      lines: '1-20',
      why: 'Filter implementation',
    },
  ],
  runFacts: { costUsd: 0.01, actions: 1, denials: 0, dispatcherId: id.person },
  contextRulesUsed: [
    { id: id.context, version: 1, body: contextRuleFixture.body },
  ],
} satisfies c.LandingCard;
export const agentScorecardFixture = {
  agentId: id.agent,
  runs: 10,
  merged: 8,
  acceptRate: 0.8,
  usdPerMerged: 2,
  reviewMinPerMerged: 10,
  revertRate: 0,
  bounceRate: 0.2,
  n: 10,
} satisfies c.AgentScorecard;
export const doraRowFixture = {
  segment: 'agent',
  deployFreqPerDay: 2,
  leadTime: { codeH: 1, waitH: 2, reviewH: 0.5 },
  changeFailureRate: 0,
  mttrH: 0,
  n: 10,
} satisfies c.DoraRow;
export const policySimulationResultFixture = {
  baseVersion: 1,
  days: 14,
  totals: {
    newlyBlocked: 1,
    newlyApprovalGated: 0,
    newlyAllowed: 0,
    unchanged: 0,
  },
  changes: [
    {
      ledgerSeq: 1,
      runId: id.run,
      actionId: id.action,
      kind: 'fs.write',
      target: changedFileFixture.path,
      before: decisionFixture,
      after: {
        effect: 'deny',
        reason: 'Denied by draft',
        ruleId: 'draft:deny',
      },
    },
  ],
} satisfies c.PolicySimulationResult;
export const ledgerVerifyResultFixture = {
  ok: true,
  pinned: false,
  entries: 1,
  headSeq: 1,
  headHash: ledgerEntryFixture.hash,
  verifiedAt: at,
} satisfies c.LedgerVerifyResult;
export const evidenceExportFixture = {
  generatedAt: at,
  range: { from: at, to: at },
  publicKey: 'fixture-public-key',
  entries: [ledgerEntryFixture],
  verification: ledgerVerifyResultFixture,
  approvals: [approvalFixture],
  policyBundles: [policyBundleFixture],
  controlMapping: [
    { control: 'CC8.1', description: 'Change approvals', entrySeqs: [1] },
  ],
} satisfies c.EvidenceExport;
export const blastRadiusFixture = {
  incident: incidentFixture,
  deploys: [deployFixture],
  changeSets: [changeSetFixture],
  runs: [
    {
      runId: id.run,
      agentId: id.agent,
      model: 'sim',
      policyVersion: 1,
      approvers: [id.person],
      dispatcherId: id.person,
    },
  ],
  related: [
    { deployId: id.deploy, changeSetIds: [id.changeSet], reason: 'Same area' },
  ],
} satisfies c.BlastRadius;
export const runContextFixture = {
  run: runFixture,
  ticket: ticketFixture,
  acceptanceCriteria: ticketFixture.acceptanceCriteria,
  claims: [claimFixture],
  contextRules: [contextRuleFixture],
  policySummary: {
    version: 1,
    sha256: policyBundleFixture.sha256,
    highlights: ['Default deny egress'],
    allowedEgressHosts: ['registry.npmjs.org'],
    tierRequirements: {
      T0_trivial: ['ci_green'],
      T1_low: ['ci_green', 'tests_run'],
      T2_standard: ['ci_green', 'tests_run', 'preview_url', 'plan_link'],
      T3_high: [
        'ci_green',
        'tests_run',
        'tests_added',
        'preview_url',
        'plan_link',
        'security_scan',
      ],
      T4_critical: [
        'ci_green',
        'tests_run',
        'tests_added',
        'preview_url',
        'plan_link',
        'security_scan',
      ],
    },
  },
  budget: budgetFixture,
} satisfies c.RunContext;

export const ledgerAppendInputFixture = {
  actor: actorFixture,
  type: 'run.created',
  subject: ledgerSubjectFixture,
  payload: { state: 'preflight' },
  policyVersion: 1,
} satisfies c.LedgerAppendInput;
export const policyActionContextFixture = {
  action: {
    kind: 'fs.write',
    target: changedFileFixture.path,
    meta: {},
    outsideWorktree: false,
  },
  run: {
    id: id.run,
    taint: 'clean',
    claimedPaths: ['src/catalog/**'],
    repoId: id.repo,
  },
  agent: { id: id.agent, vendor: 'internal', kind: 'coding', autonomyLevel: 2 },
  areas: [{ id: id.area, sensitivity: 'low', tags: [] }],
} satisfies c.PolicyActionContext;
export const riskInputFixture = {
  changeSet: changeSetFixture,
  areas: [serviceAreaFixture],
  taint: taintFixture,
  overlaps: [],
  agentStats: { acceptanceRate30d: 0.8, runs: 10 },
  authorType: 'agent',
  policy: policyFileFixture,
} satisfies c.RiskInput;
export const arrivalGateInputFixture = {
  changeSet: changeSetFixture,
  evidence: evidenceFixture,
  risk: riskAssessmentFixture,
  policy: policyFileFixture,
} satisfies c.ArrivalGateInput;
export const reviewRoutingInputFixture = {
  changeSet: changeSetFixture,
  risk: riskAssessmentFixture,
  gate: gateResultFixture,
  run: runFixture,
  areas: [serviceAreaFixture],
  reviewers: [runwayReviewerFixture],
} satisfies c.ReviewRoutingInput;
export const overlapContextFixture = {
  tickets: [ticketFixture],
  symbolDependencies: [],
} satisfies c.OverlapContext;
export const costEventInputFixture = {
  runId: id.run,
  vendor: 'internal',
  at,
  source: 'llm_tokens',
  rawUnits: 1000,
  rawUnit: 'tokens',
} satisfies c.CostEventInput;
export const costRatesFixture = {
  llm_tokens: 0.00001,
  acu: 1,
  premium_request: 0.04,
  ci_minutes: 0.01,
  seat_amortized: 0.1,
} satisfies c.CostRates;
export const breakerResultFixture = {
  budget: budgetFixture,
  paused: false,
} satisfies c.BreakerResult;

const developerRunFixture = {
  id: id.run,
  ticketId: id.ticket,
  ticketTitle: 'Fix login redirect',
  agentId: id.agent,
  agentName: 'Coder',
  model: 'gpt-4.1',
  repoId: id.repo,
  state: 'awaiting_plan_approval',
  active: true,
  held: true,
  holdReason: 'Plan awaiting approval',
  costUsd: 1.25,
  budgetUsd: 20,
  createdAt: at,
  updatedAt: at,
} satisfies c.DeveloperRun;
const developerHoldFixture = {
  runId: id.run,
  kind: 'plan_approval',
  headline: 'Plan awaiting approval',
  approvalId: id.approval,
  since: at,
  needsMe: true,
} satisfies c.DeveloperHold;
const developerBySource = {
  llm_tokens: 1,
  acu: 0.25,
  premium_request: 0,
  ci_minutes: 0,
  seat_amortized: 0,
};
const developerDecision = {
  effect: 'allow',
  reason: 'Default allow',
  ruleId: 'default',
} satisfies c.Decision;
export const DEVELOPER_API_FIXTURES = {
  getDeveloperMe: {
    query: { person: id.person },
    response: {
      personId: id.person,
      personName: 'Priya',
      generatedAt: at,
      runs: [developerRunFixture],
      holds: [developerHoldFixture],
      landing: [
        {
          changeSetId: id.changeSet,
          runId: id.run,
          repoId: id.repo,
          title: 'Fix login redirect',
          ciStatus: 'green',
          lane: 'standard',
          passed: false,
          missing: ['tests_added'],
        },
      ],
      spend: {
        weekUsd: 1.25,
        monthUsd: 1.25,
        activeUsd: 1.25,
        bySource: developerBySource,
      },
      tips: [{ id: 'why', text: 'Run fd why <run> to see hold reasons.' }],
    } satisfies c.DeveloperMeResponse,
  },
  getRunWhy: {
    params: { id: id.run },
    response: {
      runId: id.run,
      state: 'awaiting_plan_approval',
      held: true,
      headline: 'Plan awaiting approval',
      reasons: [
        {
          kind: 'plan_approval',
          message: 'Plan awaiting approval',
          approvalId: id.approval,
          at,
        },
      ],
      missingEvidence: [],
      fixes: ['Ask a reviewer to approve the plan.'],
    } satisfies c.RunWhyResponse,
  },
  getRunReplayInput: {
    params: { id: id.run },
    response: {
      runId: id.run,
      policy: { version: 1, yaml: 'version: 1\nrules: []\n' },
      steps: [
        {
          actionId: id.action,
          at,
          recorded: developerDecision,
          ctx: {
            action: {
              kind: 'fs.write',
              target: 'src/login.ts',
              meta: {},
              outsideWorktree: false,
            },
            run: {
              id: id.run,
              taint: 'clean',
              claimedPaths: ['src/**'],
              repoId: id.repo,
            },
            agent: {
              id: id.agent,
              vendor: 'devin',
              kind: 'coding',
              autonomyLevel: 2,
            },
            areas: [],
          },
        },
      ],
    } satisfies c.RunReplayInput,
  },
  getDeveloperCost: {
    query: { run: id.run, days: 30 },
    response: {
      scope: { kind: 'run', id: id.run },
      days: 30,
      totalUsd: 1.25,
      bySource: developerBySource,
      runs: [
        {
          runId: id.run,
          ticketTitle: 'Fix login redirect',
          state: 'executing',
          usd: 1.25,
        },
      ],
    } satisfies c.DeveloperCostResponse,
  },
  getDeveloperDigest: {
    query: { person: id.person, weekStart: '2025-01-06' },
    response: {
      personId: id.person,
      personName: 'Priya',
      weekStart: '2025-01-06',
      weekEnd: '2025-01-13',
      runs: { started: 1, active: 1, merged: 0, bounced: 0, abandoned: 0 },
      merges: [],
      holds: {
        count: 1,
        byKind: { plan_approval: 1 },
        topRules: [],
      },
      waste: {
        available: false,
        wastedUsd: 0,
        wastedTokens: 0,
        findings: 0,
        topKinds: [],
      },
      cost: { totalUsd: 1.25, prevWeekUsd: 0, bySource: developerBySource },
      highlights: ['1 run started'],
      markdown: '# Weekly agent digest',
    } satisfies c.DeveloperDigest,
  },
  sendDeveloperDigest: {
    body: { sink: 'slack' as const, weekStart: '2025-01-06' },
    response: {
      sink: 'slack',
      delivered: true,
      stub: true,
      channel: '@priya',
      preview: '# Weekly agent digest',
    } satisfies c.SendDigestResponse,
  },
  getRepoHealth: {
    params: { repoId: id.repo },
    query: { windowDays: 30 },
    response: {
      repoId: id.repo,
      repoName: 'web',
      windowDays: 30,
      generatedAt: at,
      agentRuns: 1,
      finished: 1,
      merged: 1,
      bounced: 0,
      reverted: 0,
      abandoned: 0,
      successRate: 1,
      reviewLatency: { samples: 1, medianMinutes: 30, p90Minutes: 30 },
      strugglingFiles: [{ path: 'src/login.ts', runs: 1, failures: 0 }],
      strugglingServices: [
        {
          areaId: id.area,
          name: 'auth',
          runs: 1,
          failures: 0,
          successRate: 1,
        },
      ],
      flakyTests: [],
    } satisfies c.RepoHealthResponse,
  },
};
export const API_FIXTURES = {
  listWasteFindings: {
    query: {},
    response: {
      findings: [wasteFindingFixture],
      totals: {
        wastedTokens: 2000,
        wastedUsd: 0,
        count: 1,
        byKind: { repeated_read: { count: 1, wastedUsd: 0 } },
      },
    },
  },
  createRuleFromFinding: {
    params: { id: wasteFindingFixture.id },
    body: {},
    response: { rule: contextRuleFixture, created: true },
  },
  getRepoContextPack: {
    params: { repoId: id.repo },
    query: {},
    response: repoContextPackFixture,
  },
  ...telemetryApiFixtures(id.run),
  ...BUDGET_API_FIXTURES,
  ...DEVELOPER_API_FIXTURES,
  listTickets: {
    query: { ready: 'true', team: id.team },
    response: { items: [ticketWithReadinessFixture] },
  },
  getTicket: {
    params: { id: id.ticket },
    response: ticketWithReadinessFixture,
  },
  recomputeReadiness: { params: { id: id.ticket }, response: readinessFixture },
  patchTicket: {
    params: { id: id.ticket },
    body: { title: 'Updated title' },
    response: ticketWithReadinessFixture,
  },
  dispatchPreview: {
    body: { ticketId: id.ticket, agentId: id.agent },
    response: {
      estReviewMinutes: 10,
      estTierRange: ['T0_trivial', 'T1_low'],
      estCostUsd: { p50: 2, n: 10 },
      claims: [{ kind: 'ticket', target: id.ticket }],
      overlaps: [],
      runwayAfter: 0.2,
      wouldQueue: false,
    },
  },
  createRun: {
    body: { ticketId: id.ticket, agentId: id.agent },
    response: { run: runFixture, overlaps: [] },
  },
  listRuns: {
    query: { state: 'preflight,planning' },
    response: { items: [runFixture] },
  },
  getRun: { params: { id: id.run }, response: runDetailFixture },
  submitPlan: {
    params: { id: id.run },
    body: { steps: [planStepFixture] },
    response: {
      plan: planFixture,
      approval: 'pending',
      approvalId: id.approval,
    },
  },
  preflightAction: {
    params: { id: id.run },
    body: { kind: 'fs.write', target: changedFileFixture.path, meta: {} },
    response: {
      actionId: id.action,
      decision: decisionFixture,
      explanation: [
        {
          ruleId: decisionFixture.ruleId,
          effect: 'allow',
          reason: decisionFixture.reason,
        },
      ],
    },
  },
  reportAction: {
    params: { id: id.run },
    body: {
      kind: 'fs.write',
      target: changedFileFixture.path,
      meta: {},
      result: actionResultFixture,
    },
    response: { ok: true, taint: taintFixture },
  },
  reportCost: {
    params: { id: id.run },
    body: { source: 'llm_tokens', rawUnits: 1000, rawUnit: 'tokens' },
    response: { spentUsd: 0.01, remainingUsd: 14.99, paused: false },
  },
  reportProgress: {
    params: { id: id.run },
    body: { kind: 'test_passed' },
    response: { turnsWithoutProgress: 0 },
  },
  submitChange: {
    params: { id: id.run },
    body: {
      branch: changeSetFixture.branch,
      files: [changedFileFixture],
      evidence: [
        { kind: evidenceItemFixture.kind, value: evidenceItemFixture.value },
      ],
    },
    response: {
      changeSetId: id.changeSet,
      tier: 'T0_trivial',
      score: 5,
      lane: 'auto_merge',
      missing: [],
      reasons: [],
    },
  },
  pauseRun: {
    params: { id: id.run },
    body: { reason: 'Review needed' },
    response: { ...runFixture, state: 'paused' },
  },
  resumeRun: {
    params: { id: id.run },
    body: {},
    response: { ...runFixture, state: 'executing' },
  },
  abandonRun: {
    params: { id: id.run },
    body: {},
    response: { ...runFixture, state: 'abandoned' },
  },
  extendBudget: {
    params: { id: id.run },
    body: { addUsd: 5 },
    response: runFixture,
  },
  redispatchRun: {
    params: { id: id.run },
    body: { agentId: id.agent },
    response: { run: runFixture },
  },
  listApprovals: {
    query: { mine: 'true', status: 'pending' },
    response: { items: [approvalViewFixture] },
  },
  decideApproval: {
    params: { id: id.approval },
    body: { decision: 'approve' },
    response: {
      ...approvalFixture,
      status: 'approved',
      approvals: [approvalVoteFixture],
    },
  },
  listOverlaps: {
    query: { active: 'true' },
    response: { items: [overlapFixture] },
  },
  resolveOverlap: {
    params: { id: id.overlap },
    body: { resolution: 'proceed' },
    response: { ...overlapFixture, resolution: 'proceed' },
  },
  getArrivals: {
    query: { team: id.team },
    response: {
      teamId: id.team,
      runway: runwayFixture,
      lanes: {
        auto_merge: [arrivalItemFixture],
        standard: [],
        high_risk: [],
        triage: [],
        bounced: [],
      },
      bouncedThisWeek: 0,
      topBounceReasons: [],
    },
  },
  getLandingCard: {
    params: { id: id.changeSet },
    response: landingCardFixture,
  },
  reviewChangeSet: {
    params: { id: id.changeSet },
    body: { outcome: 'approved' },
    response: {
      assignment: { ...reviewAssignmentFixture, outcome: 'approved' },
      changeSet: changeSetFixture,
      runState: 'merged',
      proposedRuleIds: [],
    },
  },
  holdAutoMerge: { params: { id: id.changeSet }, response: changeSetFixture },
  getCapacity: {
    query: { team: id.team },
    response: { teams: [runwayFixture] },
  },
  getOutcomes: {
    query: { segment: 'agent' },
    response: {
      from: at,
      to: at,
      scorecards: [agentScorecardFixture],
      dora: [doraRowFixture],
      series: {
        costPerMerged: [{ date: '2025-01-06', usd: 2 }],
        runwayUtilization: [{ date: '2025-01-06', teamId: id.team, pct: 10 }],
      },
      illustrative: true,
    },
  },
  getPolicy: {
    response: {
      active: {
        ...policyBundleFixture,
        status: 'active',
        activatedBy: id.person,
        activatedAt: at,
      },
      parsed: policyFileFixture,
      drafts: [policyBundleFixture],
    },
  },
  savePolicyDraft: {
    body: { yaml: 'version: 1' },
    response: { bundle: policyBundleFixture },
  },
  simulatePolicy: {
    body: { yaml: 'version: 1' },
    response: policySimulationResultFixture,
  },
  activatePolicy: {
    body: { bundleId: id.policy },
    response: { approvalId: id.approval },
  },
  listLedger: {
    query: { subject: 'run:' + id.run },
    response: { items: [ledgerEntryFixture] },
  },
  verifyLedger: { response: ledgerVerifyResultFixture },
  exportLedger: {
    query: { from: at, to: at, controls: 'CC8.1,CC5.1' },
    response: evidenceExportFixture,
  },
  listContextRules: {
    query: { status: 'proposed' },
    response: { items: [contextRuleFixture] },
  },
  createContextRule: {
    body: {
      scopeGlobs: contextRuleFixture.scopeGlobs,
      body: contextRuleFixture.body,
    },
    response: contextRuleFixture,
  },
  acceptProposal: {
    params: { id: id.context },
    body: {},
    response: { ...contextRuleFixture, status: 'active' },
  },
  rejectProposal: {
    params: { id: id.context },
    response: { ...contextRuleFixture, status: 'retired' },
  },
  exportContext: {
    query: { format: 'agents_md', repo: id.repo },
    response: {
      format: 'agents_md',
      filename: 'AGENTS.md',
      content: contextRuleFixture.body,
    },
  },
  listIncidents: { query: {}, response: { items: [incidentFixture] } },
  getBlastRadius: { params: { id: id.incident }, response: blastRadiusFixture },
  revertChangeSet: {
    params: { id: id.changeSet },
    response: {
      changeSet: { ...changeSetFixture, revertedAt: at },
      simulated: true,
    },
  },
  getOrg: {
    response: {
      org: orgFixture,
      teams: [teamFixture],
      people: [personFixture],
      repos: [repoFixture],
      serviceAreas: [serviceAreaFixture],
      agents: [agentFixture],
    },
  },
  listAlerts: { query: { open: 'true' }, response: { items: [alertFixture] } },
  runScenario: {
    params: { name: 'flood' },
    response: { scenario: 'flood', startedAt: at, runIds: [id.run] },
  },
  simClock: {
    body: { action: 'step' },
    response: { paused: true, speed: 1, now: at },
  },
  resetDemo: { response: { status: 'resetting', requestedAt: at } },
  githubWebhook: { body: { action: 'opened' }, response: { ok: true } },
  listIntegrations: {
    response: {
      items: [
        {
          kind: 'tracker',
          provider: 'seed',
          mode: 'simulated',
          connected: false,
          detail: 'Offline simulator',
        },
      ],
    },
  },
  syncIntegration: {
    params: { kind: 'tracker' },
    response: {
      status: {
        kind: 'tracker',
        provider: 'seed',
        mode: 'simulated',
        connected: true,
        detail: 'Offline simulator',
      },
      synced: 0,
    },
  },
  health: { response: { status: 'ok', version: '0.0.0', sim: true, db: 'ok' } },
} satisfies {
  [K in c.EndpointId]: {
    response: z.input<(typeof c.ENDPOINTS)[K]['response']>;
    params?: (typeof c.ENDPOINTS)[K] extends {
      params: infer S extends z.ZodTypeAny;
    }
      ? z.input<S>
      : never;
    query?: (typeof c.ENDPOINTS)[K] extends {
      query: infer S extends z.ZodTypeAny;
    }
      ? z.input<S>
      : never;
    body?: (typeof c.ENDPOINTS)[K] extends {
      body: infer S extends z.ZodTypeAny;
    }
      ? z.input<S>
      : never;
  };
};

export const SSE_FIXTURES = [
  { id: '1', at, type: 'run.updated', data: { run: runFixture } },
  {
    id: '2',
    at,
    type: 'approval.created',
    data: { approval: approvalFixture },
  },
  {
    id: '3',
    at,
    type: 'approval.decided',
    data: { approval: { ...approvalFixture, status: 'approved' } },
  },
  {
    id: '4',
    at,
    type: 'lane.changed',
    data: {
      changeSetId: id.changeSet,
      runId: id.run,
      lane: 'auto_merge',
      tier: 'T0_trivial',
    },
  },
  { id: '5', at, type: 'alert', data: { alert: alertFixture } },
  { id: '6', at, type: 'capacity.updated', data: { runway: runwayFixture } },
  {
    id: '7',
    at,
    type: 'ledger.appended',
    data: { seq: 1, type: 'run.created', subject: ledgerSubjectFixture },
  },
  { id: '8', at, type: 'heartbeat', data: {} },
  {
    id: '9',
    at,
    type: 'ops.metrics',
    data: { summary: c.emptyOpsSummary(at) },
  },
] satisfies c.SseEvent[];

export const MCP_FIXTURES = {
  get_repo_context: {
    input: { runId: id.run },
    output: repoContextPackFixture,
  },
  report_telemetry: {
    input: API_FIXTURES.ingestTelemetry.body,
    output: API_FIXTURES.ingestTelemetry.response,
  },
  claim_task: {
    input: { agentId: id.agent, ticketKey: ticketFixture.externalKey },
    output: { runId: id.run, state: 'preflight' },
  },
  get_run_context: { input: { runId: id.run }, output: runContextFixture },
  submit_plan: {
    input: { runId: id.run, steps: [planStepFixture] },
    output: { approval: 'pending', approvalId: id.approval },
  },
  preflight_action: {
    input: { runId: id.run, ...API_FIXTURES.preflightAction.body },
    output: API_FIXTURES.preflightAction.response,
  },
  report_action: {
    input: { runId: id.run, ...API_FIXTURES.reportAction.body },
    output: API_FIXTURES.reportAction.response,
  },
  report_progress: {
    input: { runId: id.run, ...API_FIXTURES.reportProgress.body },
    output: API_FIXTURES.reportProgress.response,
  },
  report_cost: {
    input: { runId: id.run, ...API_FIXTURES.reportCost.body },
    output: API_FIXTURES.reportCost.response,
  },
  check_overlap: {
    input: { runId: id.run, paths: ['src/catalog/**'], symbols: [] },
    output: { overlaps: [overlapFixture] },
  },
  submit_change: {
    input: { runId: id.run, ...API_FIXTURES.submitChange.body },
    output: { tier: 'T0_trivial', lane: 'auto_merge', missing: [] },
  },
  await_approval: {
    input: { runId: id.run, approvalId: id.approval },
    output: { status: 'pending' },
  },
  get_run_status: {
    input: { runId: id.run },
    output: {
      state: 'preflight',
      pendingApprovals: [approvalFixture],
      budget: budgetFixture,
    },
  },
} satisfies {
  [K in c.McpToolName]: {
    input: z.input<(typeof c.MCP_TOOLS)[K]['input']>;
    output: z.input<(typeof c.MCP_TOOLS)[K]['output']>;
  };
};
