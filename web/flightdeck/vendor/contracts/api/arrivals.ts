import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import * as shared from '../common';
export const ArrivalItemSchema = z.object({
  changeSet: e.ChangeSetSchema,
  runId: ids.RunIdSchema.optional(),
  agentId: ids.AgentIdSchema.optional(),
  tier: shared.RiskTierSchema,
  score: z.number(),
  lane: e.LaneSchema,
  gate: e.GateResultSchema.optional(),
  estMinutes: z.number(),
  assignees: ids.PersonIdSchema.array(),
  autoMergeAt: ids.IsoDateTimeSchema.optional(),
  tainted: z.boolean(),
});
export type ArrivalItem = z.infer<typeof ArrivalItemSchema>;
export const GetArrivalsQuerySchema = z.object({
  team: ids.TeamIdSchema.optional(),
});
export type GetArrivalsQuery = z.infer<typeof GetArrivalsQuerySchema>;
export const GetArrivalsResponseSchema = z.object({
  teamId: ids.TeamIdSchema.optional(),
  triageOwnerId: ids.PersonIdSchema.optional(),
  runway: e.RunwaySchema,
  runways: e.RunwaySchema.array().optional(),
  lanes: z.object({
    auto_merge: ArrivalItemSchema.array(),
    standard: ArrivalItemSchema.array(),
    high_risk: ArrivalItemSchema.array(),
    triage: ArrivalItemSchema.array(),
    bounced: ArrivalItemSchema.array(),
  }),
  bouncedThisWeek: z.number(),
  topBounceReasons: z.object({ reason: z.string(), count: z.number() }).array(),
});
export type GetArrivalsResponse = z.infer<typeof GetArrivalsResponseSchema>;
