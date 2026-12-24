import { newId, type Run, type RunTraceResponse } from '@flightdeck/contracts';

export function mockRunTrace(run: Run): RunTraceResponse {
  const durationMs = Math.max(
    0,
    Date.parse(run.updatedAt) - Date.parse(run.createdAt),
  );
  return {
    runId: run.id,
    spans: [
      {
        id: newId('span', {
          now: Date.parse(run.createdAt),
          random: () => 0.5,
        }),
        runId: run.id,
        parentId: null,
        kind: 'turn',
        index: 0,
        contextTokens: 4000,
        startedAt: run.createdAt,
        endedAt: run.updatedAt,
        durationMs,
      },
    ],
    summary: {
      runId: run.id,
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
      peakContextTokens: 4000,
      tokensCompacted: 0,
      durationMs,
      models: [],
    },
  };
}
