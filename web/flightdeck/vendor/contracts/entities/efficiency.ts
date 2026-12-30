import { z } from 'zod';
import {
  AgentIdSchema,
  RunIdSchema,
  RepoIdSchema,
  TeamIdSchema,
  IsoDateTimeSchema,
} from '../ids';

export const WASTE_KINDS = [
  'loop',
  'repeated_read',
  'oversized_context',
  'failed_tool_streak',
  'compaction_regression',
  'overpowered_model',
] as const;
export const WasteKindSchema = z.enum(WASTE_KINDS);
export type WasteKind = z.infer<typeof WasteKindSchema>;
const count = z.number().finite().int().nonnegative();
const amount = z.number().finite().nonnegative();
export const WasteSuggestionSchema = z.object({
  kind: z.enum(['rule', 'model_downgrade', 'context_hint']),
  text: z.string().min(1),
  scopeGlobs: z.string().array().optional(),
  targetModel: z.string().optional(),
});
export type WasteSuggestion = z.infer<typeof WasteSuggestionSchema>;
export const WasteFindingSchema = z.object({
  id: z.string().min(1),
  kind: WasteKindSchema,
  runId: RunIdSchema,
  agentId: AgentIdSchema,
  teamId: TeamIdSchema.optional(),
  repoId: RepoIdSchema.optional(),
  model: z.string().optional(),
  severity: z.enum(['low', 'medium', 'high']),
  title: z.string().min(1),
  detail: z.string().min(1),
  evidenceSpanIds: z.string().min(1).array().min(1),
  wastedTokens: amount,
  wastedUsd: amount,
  suggestion: WasteSuggestionSchema,
  detectedAt: IsoDateTimeSchema,
});
export type WasteFinding = z.infer<typeof WasteFindingSchema>;
export const RepoContextPackSchema = z.object({
  repoId: RepoIdSchema,
  generatedAt: IsoDateTimeSchema,
  windowDays: z.number().finite().positive(),
  sourceRunCount: count,
  failureModes: z
    .object({
      kind: z.enum([
        'ci_failure',
        'policy_denial',
        'incident',
        'rework',
        'review_bounce',
      ]),
      summary: z.string(),
      count,
      lastSeenAt: IsoDateTimeSchema,
      paths: z.string().array(),
      evidenceRefs: z.string().array(),
    })
    .array(),
  conventions: z
    .object({
      scopeGlobs: z.string().array(),
      body: z.string(),
      source: z.enum(['context_rule', 'review_pattern']),
      occurrences: count,
      ruleId: z.string().optional(),
      evidenceRefs: z.string().array(),
    })
    .array(),
  hotFiles: z
    .object({ path: z.string(), changes: count, reworks: count, reads: count })
    .array(),
  flakyTests: z
    .object({
      name: z.string(),
      failures: count,
      passes: count,
      lastSeenAt: IsoDateTimeSchema,
    })
    .array(),
  hints: z.string().array(),
  markdown: z.string(),
  estimate: z.object({
    packTokens: amount,
    baselineTokensPerRun: amount,
    projectedTokensPerRun: amount,
    baselineTurnsPerRun: amount,
    projectedTurnsPerRun: amount,
    sampleRuns: count,
    method: z.string(),
  }),
});
export type RepoContextPack = z.infer<typeof RepoContextPackSchema>;
