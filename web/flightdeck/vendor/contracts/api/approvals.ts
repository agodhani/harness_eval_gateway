import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { ListQuerySchema, QueryBooleanSchema, paginated } from './common';
export const ApprovalParamsSchema = z.object({ id: ids.ApprovalIdSchema });
export type ApprovalParams = z.infer<typeof ApprovalParamsSchema>;
export const ApprovalViewSchema = z.object({
  approval: e.ApprovalSchema,
  run: e.RunSchema,
  action: e.ActionSchema.pick({
    kind: true,
    target: true,
    method: true,
  }).optional(),
  canDecide: z.boolean(),
  cannotDecideReason: z.string().optional(),
});
export type ApprovalView = z.infer<typeof ApprovalViewSchema>;
export const ListApprovalsQuerySchema = ListQuerySchema.extend({
  mine: QueryBooleanSchema.optional(),
  status: e.ApprovalStatusSchema.optional(),
  scope: e.ApprovalScopeSchema.optional(),
  team: ids.TeamIdSchema.optional(),
});
export type ListApprovalsQuery = z.infer<typeof ListApprovalsQuerySchema>;
export const ListApprovalsResponseSchema = paginated(ApprovalViewSchema);
export type ListApprovalsResponse = z.infer<typeof ListApprovalsResponseSchema>;
export const DecideApprovalBodySchema = z.object({
  decision: e.ApprovalVoteDecisionSchema,
  note: z.string().optional(),
  killRun: z.boolean().optional(),
});
export type DecideApprovalBody = z.infer<typeof DecideApprovalBodySchema>;
