import type {
  TurnSpan,
  ModelCallSpan,
  CompactionSpan,
  ToolCallSpan,
} from './entities/telemetry';

const common = {
  runId: 'run_00000000000000000000000000',
  parentId: 'span_00000000000000000000000000',
  startedAt: '2025-01-01T00:00:00.000Z',
  endedAt: '2025-01-01T00:00:01.000Z',
  durationMs: 1000,
};
export const turnSpanFixture: TurnSpan = {
  ...common,
  id: 'span_00000000000000000000000000',
  parentId: null,
  kind: 'turn',
  index: 0,
  contextTokens: 1000,
};
export const modelCallSpanFixture: ModelCallSpan = {
  ...common,
  id: 'span_00000000000000000000000001',
  kind: 'model_call',
  vendor: 'devin',
  model: 'demo',
  tokensIn: 100,
  tokensOut: 20,
  tokensCached: 40,
  contextTokens: 1200,
  latencyMs: 1000,
  costUsd: 0.25,
  stopReason: 'end_turn',
  retries: 1,
};
export const compactionSpanFixture: CompactionSpan = {
  ...common,
  id: 'span_00000000000000000000000002',
  kind: 'compaction',
  tokensBefore: 1200,
  tokensAfter: 600,
  strategy: 'summarize',
  trigger: 'threshold',
  droppedItems: [{ kind: 'message', count: 2, tokens: 600 }],
  summary: 'Earlier work',
};
const toolCallSpanFixture: ToolCallSpan = {
  ...common,
  id: 'span_00000000000000000000000003',
  kind: 'tool_call',
  name: 'read_file',
  ok: false,
  errorCode: 'not_found',
  bytesIn: 10,
  bytesOut: 0,
};
export const TELEMETRY_SPAN_FIXTURES = [
  turnSpanFixture,
  modelCallSpanFixture,
  compactionSpanFixture,
  toolCallSpanFixture,
];

export function telemetryApiFixtures(runId: string) {
  const span = { ...turnSpanFixture, runId };
  return {
    getRunTrace: {
      params: { id: runId },
      response: {
        runId,
        spans: [span],
        summary: {
          runId,
          turns: 1,
          modelCalls: 0,
          toolCalls: 0,
          toolErrors: 0,
          compactions: 0,
          tokensIn: 0,
          tokensOut: 0,
          tokensCached: 0,
          cacheHitPct: 0,
          costUsd: 0,
          retries: 0,
          peakContextTokens: span.contextTokens,
          tokensCompacted: 0,
          durationMs: span.durationMs,
          models: [],
        },
      },
    },
    ingestTelemetry: {
      body: { spans: [span] },
      response: { accepted: 1, duplicates: 0, rejected: [] },
    },
    ingestTelemetryOtlp: {
      body: { resourceSpans: [] },
      response: { partialSuccess: { rejectedSpans: 0, errorMessage: '' } },
    },
  };
}
