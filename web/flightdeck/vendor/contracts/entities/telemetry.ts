import { z } from 'zod';
import {
  IsoDateTimeSchema,
  RunIdSchema,
  TelemetrySpanIdSchema,
} from '../ids';
import { AgentVendorSchema } from './agents';

const count = z.number().int().nonnegative();
const usd = z.number().finite().nonnegative();
export const TELEMETRY_SPAN_KINDS = [
  'turn',
  'model_call',
  'compaction',
  'tool_call',
] as const;
export type TelemetrySpanKind = (typeof TELEMETRY_SPAN_KINDS)[number];
const common = {
  id: TelemetrySpanIdSchema,
  runId: RunIdSchema,
  parentId: TelemetrySpanIdSchema.nullable(),
  stepId: z.string().min(1).optional(),
  turnIndex: count.optional(),
  startedAt: IsoDateTimeSchema,
  endedAt: IsoDateTimeSchema,
  durationMs: count,
  attributes: z
    .record(
      z.string().min(1).max(128),
      z.union([z.string().max(2000), z.number().finite(), z.boolean()]),
    )
    .refine((value) => Object.keys(value).length <= 64, 'At most 64 attributes')
    .optional(),
};
export const TurnSpanSchema = z.object({
  ...common,
  kind: z.literal('turn'),
  index: count,
  contextTokens: count,
});
export const ModelCallSpanSchema = z.object({
  ...common,
  kind: z.literal('model_call'),
  vendor: AgentVendorSchema,
  model: z.string().min(1),
  tokensIn: count,
  tokensOut: count,
  tokensCached: count,
  cacheWriteTokens: count.optional(),
  contextTokens: count,
  latencyMs: count,
  ttftMs: count.optional(),
  costUsd: usd,
  stopReason: z.enum([
    'end_turn',
    'tool_use',
    'max_tokens',
    'stop_sequence',
    'content_filter',
    'error',
    'other',
  ]),
  retries: count,
  error: z.string().optional(),
});
const compaction = z.object({
  ...common,
  kind: z.literal('compaction'),
  tokensBefore: count,
  tokensAfter: count,
  strategy: z.enum(['summarize', 'truncate', 'drop_tool_results', 'other']),
  trigger: z.enum(['threshold', 'manual', 'error']),
  droppedItems: z
    .object({
      kind: z.enum(['message', 'tool_result', 'file', 'plan', 'other']),
      count,
      tokens: count,
    })
    .array(),
  summary: z.string().max(2000),
});
const validCompaction = (span: z.infer<typeof compaction>) =>
  span.tokensAfter <= span.tokensBefore;
export const CompactionSpanSchema = compaction.refine(
  validCompaction,
  'tokensAfter must not exceed tokensBefore',
);
export const ToolCallSpanSchema = z.object({
  ...common,
  kind: z.literal('tool_call'),
  name: z.string().min(1),
  ok: z.boolean(),
  errorCode: z.string().optional(),
  bytesIn: count,
  bytesOut: count,
});
export const TelemetrySpanSchema = z
  .discriminatedUnion('kind', [
    TurnSpanSchema,
    ModelCallSpanSchema,
    compaction,
    ToolCallSpanSchema,
  ])
  .refine(
    (span) => span.kind !== 'compaction' || validCompaction(span),
    'tokensAfter must not exceed tokensBefore',
  );
export type TurnSpan = z.infer<typeof TurnSpanSchema>;
export type ModelCallSpan = z.infer<typeof ModelCallSpanSchema>;
export type CompactionSpan = z.infer<typeof CompactionSpanSchema>;
export type ToolCallSpan = z.infer<typeof ToolCallSpanSchema>;
export type TelemetrySpan = z.infer<typeof TelemetrySpanSchema>;

export const RunTelemetrySummarySchema = z.object({
  runId: RunIdSchema,
  turns: count,
  modelCalls: count,
  toolCalls: count,
  toolErrors: count,
  compactions: count,
  tokensIn: count,
  tokensOut: count,
  tokensCached: count,
  cacheHitPct: z.number().finite().min(0).max(100),
  costUsd: usd,
  retries: count,
  peakContextTokens: count,
  tokensCompacted: count,
  durationMs: count,
  models: z
    .object({
      vendor: AgentVendorSchema,
      model: z.string().min(1),
      calls: count,
      tokensIn: count,
      tokensOut: count,
      costUsd: usd,
    })
    .array(),
});
export type RunTelemetrySummary = z.infer<typeof RunTelemetrySummarySchema>;
