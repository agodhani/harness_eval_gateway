import type {
  RepoContextPack,
  WasteFinding,
  WasteSuggestion,
} from './index';

const suffix = '01JH0000000000000000000000';
export const wasteSuggestionFixture = {
  kind: 'context_hint',
  text: 'Pin src/main.ts.',
  scopeGlobs: ['src/**'],
} satisfies WasteSuggestion;
export const wasteFindingFixture = {
  id: `waste_repeated_read_run_${suffix}_span1`,
  kind: 'repeated_read',
  runId: `run_${suffix}`,
  agentId: `agent_${suffix}`,
  severity: 'low',
  title: 'Repeated read',
  detail: 'Read a file three times.',
  evidenceSpanIds: ['span1', 'span2', 'span3'],
  wastedTokens: 2000,
  wastedUsd: 0,
  suggestion: wasteSuggestionFixture,
  detectedAt: '2025-01-06T12:00:00.000Z',
} satisfies WasteFinding;
export const repoContextPackFixture = {
  repoId: `repo_${suffix}`,
  generatedAt: '2025-01-06T12:00:00.000Z',
  windowDays: 30,
  sourceRunCount: 1,
  failureModes: [
    {
      kind: 'ci_failure',
      summary: 'Unit failure',
      count: 1,
      lastSeenAt: '2025-01-06T12:00:00.000Z',
      paths: ['src/main.ts'],
      evidenceRefs: ['ci:1'],
    },
  ],
  conventions: [
    {
      scopeGlobs: ['src/**'],
      body: 'Test changes.',
      source: 'review_pattern',
      occurrences: 1,
      evidenceRefs: ['review:1'],
    },
  ],
  hotFiles: [{ path: 'src/main.ts', changes: 1, reworks: 0, reads: 3 }],
  flakyTests: [
    {
      name: 'unit',
      failures: 1,
      passes: 2,
      lastSeenAt: '2025-01-06T12:00:00.000Z',
    },
  ],
  hints: ['Pin main.ts'],
  markdown: '# Context',
  estimate: {
    packTokens: 10,
    baselineTokensPerRun: 100,
    projectedTokensPerRun: 90,
    baselineTurnsPerRun: 2,
    projectedTurnsPerRun: 1,
    sampleRuns: 1,
    method: 'historical',
  },
} satisfies RepoContextPack;
