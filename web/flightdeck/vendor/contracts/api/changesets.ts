import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
export const ChangeSetParamsSchema = z.object({ id: ids.ChangeSetIdSchema });
export type ChangeSetParams = z.infer<typeof ChangeSetParamsSchema>;
export const LandingCardSchema = z.object({
  changeSet: e.ChangeSetSchema,
  run: e.RunSchema.optional(),
  ticket: e.TicketSchema.optional(),
  evidence: e.EvidenceSchema,
  risk: e.RiskAssessmentSchema,
  gate: e.GateResultSchema,
  assignments: e.ReviewAssignmentSchema.array(),
  whereToLook: z
    .object({ path: z.string(), lines: z.string().optional(), why: z.string() })
    .array(),
  runFacts: z.object({
    costUsd: z.number(),
    actions: z.number(),
    denials: z.number(),
    planApprovedBy: ids.PersonIdSchema.optional(),
    dispatcherId: ids.PersonIdSchema.optional(),
  }),
  contextRulesUsed: z
    .object({
      id: ids.ContextRuleIdSchema,
      version: z.number(),
      body: z.string(),
    })
    .array(),
});
export type LandingCard = z.infer<typeof LandingCardSchema>;
export const ReviewChangeSetBodySchema = z.object({
  outcome: e.ReviewOutcomeSchema,
  comments: z
    .object({ body: z.string(), path: z.string().optional() })
    .array()
    .optional(),
});
export type ReviewChangeSetBody = z.infer<typeof ReviewChangeSetBodySchema>;
export const ReviewChangeSetResponseSchema = z.object({
  assignment: e.ReviewAssignmentSchema,
  changeSet: e.ChangeSetSchema,
  runState: e.RunStateSchema,
  proposedRuleIds: ids.ContextRuleIdSchema.array(),
});
export type ReviewChangeSetResponse = z.infer<
  typeof ReviewChangeSetResponseSchema
>;
export const RevertChangeSetResponseSchema = z.object({
  changeSet: e.ChangeSetSchema,
  revertPrUrl: z.string().optional(),
  simulated: z.boolean(),
});
export type RevertChangeSetResponse = z.infer<
  typeof RevertChangeSetResponseSchema
>;
