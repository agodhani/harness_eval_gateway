import { z } from 'zod';
import * as ids from '../ids';
export const OUTCOME_SEGMENTS = ['author_type', 'agent', 'team'] as const;
export const OutcomeSegmentSchema = z.enum(OUTCOME_SEGMENTS);
export type OutcomeSegment = z.infer<typeof OutcomeSegmentSchema>;
export const GetOutcomesQuerySchema = z.object({
  team: ids.TeamIdSchema.optional(),
  from: ids.IsoDateTimeSchema.optional(),
  to: ids.IsoDateTimeSchema.optional(),
  segment: OutcomeSegmentSchema.optional(),
});
export type GetOutcomesQuery = z.infer<typeof GetOutcomesQuerySchema>;
export const AgentScorecardSchema = z.object({
  agentId: ids.AgentIdSchema,
  runs: z.number(),
  merged: z.number(),
  acceptRate: z.number(),
  usdPerMerged: z.number(),
  reviewMinPerMerged: z.number(),
  revertRate: z.number(),
  bounceRate: z.number(),
  n: z.number(),
});
export type AgentScorecard = z.infer<typeof AgentScorecardSchema>;
export const DoraRowSchema = z.object({
  segment: z.string(),
  deployFreqPerDay: z.number(),
  leadTime: z.object({
    codeH: z.number(),
    waitH: z.number(),
    reviewH: z.number(),
  }),
  changeFailureRate: z.number(),
  mttrH: z.number(),
  estimatedUsdPerMerged: z.number().optional(),
  n: z.number(),
});
export type DoraRow = z.infer<typeof DoraRowSchema>;
export const GetOutcomesResponseSchema = z.object({
  from: ids.IsoDateTimeSchema,
  to: ids.IsoDateTimeSchema,
  scorecards: AgentScorecardSchema.array(),
  dora: DoraRowSchema.array(),
  series: z.object({
    costPerMerged: z.object({ date: z.string(), usd: z.number() }).array(),
    runwayUtilization: z
      .object({ date: z.string(), teamId: ids.TeamIdSchema, pct: z.number() })
      .array(),
  }),
  illustrative: z.literal(true),
});
export type GetOutcomesResponse = z.infer<typeof GetOutcomesResponseSchema>;
