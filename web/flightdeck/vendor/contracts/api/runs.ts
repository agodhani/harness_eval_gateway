import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import * as shared from '../common';
import { ListQuerySchema, paginated } from './common';
export const RunParamsSchema = z.object({ id: ids.RunIdSchema });
export type RunParams = z.infer<typeof RunParamsSchema>;
export const DispatchPreviewBodySchema = z.object({
  ticketId: ids.TicketIdSchema,
  agentId: ids.AgentIdSchema,
});
export type DispatchPreviewBody = z.infer<typeof DispatchPreviewBodySchema>;
export const DispatchPreviewResponseSchema = z.object({
  estReviewMinutes: z.number(),
  estTierRange: z.tuple([shared.RiskTierSchema, shared.RiskTierSchema]),
  estCostUsd: z.object({ p50: z.number(), n: z.number() }),
  successRate: z.number().optional(),
  claims: z.object({ kind: e.ClaimKindSchema, target: z.string() }).array(),
  overlaps: e.OverlapSchema.array(),
  runwayAfter: z.number(),
  wouldQueue: z.boolean(),
});
export type DispatchPreviewResponse = z.infer<
  typeof DispatchPreviewResponseSchema
>;
export const CreateRunBodySchema = DispatchPreviewBodySchema.extend({
  model: z.string().optional(),
  budget: z
    .object({ maxUsd: z.number(), maxTurnsWithoutProgress: z.number() })
    .optional(),
  bypassRunway: z.boolean().optional(),
});
export type CreateRunBody = z.infer<typeof CreateRunBodySchema>;
export const CreateRunResponseSchema = z.object({
  run: e.RunSchema,
  queuePosition: z.number().optional(),
  overlaps: e.OverlapSchema.array(),
  approvalId: ids.ApprovalIdSchema.optional(),
});
export type CreateRunResponse = z.infer<typeof CreateRunResponseSchema>;
export const ListRunsQuerySchema = ListQuerySchema.extend({
  state: z
    .union([z.string(), z.string().array()])
    .transform((value) =>
      (Array.isArray(value) ? value : [value]).flatMap((part) =>
        part.split(','),
      ),
    )
    .pipe(e.RunStateSchema.array())
    .optional(),
  agent: ids.AgentIdSchema.optional(),
  team: ids.TeamIdSchema.optional(),
});
export type ListRunsQuery = z.infer<typeof ListRunsQuerySchema>;
export const ListRunsResponseSchema = paginated(e.RunSchema);
export type ListRunsResponse = z.infer<typeof ListRunsResponseSchema>;
export const RunDetailSchema = z.object({
  run: e.RunSchema,
  ticket: e.TicketSchema,
  agent: e.AgentSchema,
  plan: e.PlanSchema.optional(),
  claims: e.ClaimSchema.array(),
  actions: e.ActionSchema.array(),
  approvals: e.ApprovalSchema.array(),
  costs: z.object({
    bySource: z.object({
      llm_tokens: z.number(),
      acu: z.number(),
      premium_request: z.number(),
      ci_minutes: z.number(),
      seat_amortized: z.number(),
    }),
    totalUsd: z.number(),
  }),
  timeline: e.RunTimelineItemSchema.array(),
  changeSet: e.ChangeSetSchema.optional(),
  risk: e.RiskAssessmentSchema.optional(),
  gate: e.GateResultSchema.optional(),
});
export type RunDetail = z.infer<typeof RunDetailSchema>;
export const PLAN_APPROVALS = ['auto', 'pending'] as const;
export const PlanApprovalSchema = z.enum(PLAN_APPROVALS);
export type PlanApproval = z.infer<typeof PlanApprovalSchema>;
export const SubmitPlanBodySchema = z.object({
  steps: e.PlanStepSchema.array(),
});
export type SubmitPlanBody = z.infer<typeof SubmitPlanBodySchema>;
export const SubmitPlanResponseSchema = z.object({
  plan: e.PlanSchema,
  approval: PlanApprovalSchema,
  approvalId: ids.ApprovalIdSchema.optional(),
});
export type SubmitPlanResponse = z.infer<typeof SubmitPlanResponseSchema>;
export const MatchedRuleSchema = z.object({
  ruleId: z.string(),
  effect: e.DecisionEffectSchema,
  mode: e.ApprovalModeSchema.optional(),
  reason: z.string(),
});
export type MatchedRule = z.infer<typeof MatchedRuleSchema>;
export const PreflightActionBodySchema = z.object({
  kind: e.ActionKindSchema,
  target: z.string(),
  method: shared.HttpMethodSchema.optional(),
  meta: z.record(z.unknown()),
});
export type PreflightActionBody = z.infer<typeof PreflightActionBodySchema>;
export const PreflightActionResponseSchema = z.object({
  hints: z.string().array().optional(),
  actionId: ids.ActionIdSchema,
  decision: e.DecisionSchema,
  explanation: MatchedRuleSchema.array(),
  approvalId: ids.ApprovalIdSchema.optional(),
});
export type PreflightActionResponse = z.infer<
  typeof PreflightActionResponseSchema
>;
export const ReportActionBodySchema = PreflightActionBodySchema.extend({
  actionId: ids.ActionIdSchema.optional(),
  result: e.ActionResultSchema,
});
export type ReportActionBody = z.infer<typeof ReportActionBodySchema>;
export const ReportActionResponseSchema = z.object({
  ok: z.boolean(),
  taint: e.TaintSchema,
});
export type ReportActionResponse = z.infer<typeof ReportActionResponseSchema>;
export const ReportCostBodySchema = z.object({
  source: e.CostSourceSchema,
  rawUnits: z.number(),
  rawUnit: z.string(),
});
export type ReportCostBody = z.infer<typeof ReportCostBodySchema>;
export const ReportCostResponseSchema = z.object({
  spentUsd: z.number(),
  remainingUsd: z.number(),
  paused: z.boolean(),
});
export type ReportCostResponse = z.infer<typeof ReportCostResponseSchema>;
export const ReportProgressBodySchema = z.object({
  kind: e.ProgressKindSchema,
  detail: z.string().optional(),
});
export type ReportProgressBody = z.infer<typeof ReportProgressBodySchema>;
export const ReportProgressResponseSchema = z.object({
  turnsWithoutProgress: z.number(),
});
export type ReportProgressResponse = z.infer<
  typeof ReportProgressResponseSchema
>;
export const EvidenceItemInputSchema = e.EvidenceItemSchema.pick({
  kind: true,
  value: true,
});
export type EvidenceItemInput = z.infer<typeof EvidenceItemInputSchema>;
export const SubmitChangeBodySchema = z
  .object({
    branch: z.string(),
    files: e.ChangedFileSchema.array(),
    prUrl: z.string().optional(),
    prNumber: z.number().optional(),
    title: z.string().optional(),
    depsAdded: e.AddedDependencySchema.array(),
    touchesCi: z.boolean().optional(),
    evidence: EvidenceItemInputSchema.array(),
  })
  .partial({ depsAdded: true });
export type SubmitChangeBody = z.infer<typeof SubmitChangeBodySchema>;
export const SubmitChangeResponseSchema = z.object({
  changeSetId: ids.ChangeSetIdSchema,
  tier: shared.RiskTierSchema,
  score: z.number(),
  lane: e.LaneSchema,
  missing: e.EvidenceKindSchema.array(),
  reasons: z.string().array(),
});
export type SubmitChangeResponse = z.infer<typeof SubmitChangeResponseSchema>;
export const RunControlBodySchema = z.object({ reason: z.string().optional() });
export type RunControlBody = z.infer<typeof RunControlBodySchema>;
export const ExtendBudgetBodySchema = z.object({
  addUsd: z.number().optional(),
  addTurns: z.number().optional(),
});
export type ExtendBudgetBody = z.infer<typeof ExtendBudgetBodySchema>;
export const RedispatchRunBodySchema = z.object({ agentId: ids.AgentIdSchema });
export type RedispatchRunBody = z.infer<typeof RedispatchRunBodySchema>;
export const RedispatchRunResponseSchema = z.object({ run: e.RunSchema });
export type RedispatchRunResponse = z.infer<typeof RedispatchRunResponseSchema>;
