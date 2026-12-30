import { z } from 'zod';
import * as ids from '../ids';
import { ActorSchema, HttpMethodSchema } from '../common';
import { AgentVendorSchema } from './agents';
export const ACTION_KINDS = [
  'fs.read',
  'fs.write',
  'fs.delete',
  'shell.exec',
  'net.egress',
  'mcp.call',
  'git.commit',
  'git.push',
  'git.force_push',
  'pkg.install',
  'secret.read',
  'ci.edit',
  'deploy',
  'db.migrate',
  'tracker.comment',
] as const;
export const ActionKindSchema = z.enum(ACTION_KINDS);
export type ActionKind = z.infer<typeof ActionKindSchema>;
export const DECISION_EFFECTS = ['allow', 'deny', 'require_approval'] as const;
export const DecisionEffectSchema = z.enum(DECISION_EFFECTS);
export type DecisionEffect = z.infer<typeof DecisionEffectSchema>;
export const APPROVAL_MODES = ['plan', 'action', 'two_person'] as const;
export const ApprovalModeSchema = z.enum(APPROVAL_MODES);
export type ApprovalMode = z.infer<typeof ApprovalModeSchema>;
export const DecisionSchema = z.object({
  effect: DecisionEffectSchema,
  approvalMode: ApprovalModeSchema.optional(),
  requiresSecurity: z.boolean().optional(),
  reason: z.string(),
  ruleId: z.string(),
});
export type Decision = z.infer<typeof DecisionSchema>;
export const ACTION_RESULT_STATUSES = ['ok', 'error', 'skipped'] as const;
export const ActionResultStatusSchema = z.enum(ACTION_RESULT_STATUSES);
export type ActionResultStatus = z.infer<typeof ActionResultStatusSchema>;
export const ActionResultSchema = z.object({
  status: ActionResultStatusSchema,
  exitCode: z.number().int().optional(),
  summary: z.string().optional(),
  testsPassed: z.number().int().nonnegative().optional(),
  testsFailed: z.number().int().nonnegative().optional(),
});
export type ActionResult = z.infer<typeof ActionResultSchema>;
export const ActionSchema = z.object({
  id: ids.ActionIdSchema,
  runId: ids.RunIdSchema,
  kind: ActionKindSchema,
  target: z.string(),
  meta: z.record(z.unknown()),
  decision: DecisionSchema,
  policyRuleId: z.string().optional(),
  approvalId: ids.ApprovalIdSchema.optional(),
  at: ids.IsoDateTimeSchema,
  method: HttpMethodSchema.optional(),
  result: ActionResultSchema.optional(),
  taintSet: z.boolean(),
  reportedAt: ids.IsoDateTimeSchema.optional(),
});
export type Action = z.infer<typeof ActionSchema>;
export const APPROVAL_SCOPES = ['plan', 'action', 'land', 'override'] as const;
export const ApprovalScopeSchema = z.enum(APPROVAL_SCOPES);
export type ApprovalScope = z.infer<typeof ApprovalScopeSchema>;
export const APPROVAL_VOTE_DECISIONS = ['approve', 'reject'] as const;
export const ApprovalVoteDecisionSchema = z.enum(APPROVAL_VOTE_DECISIONS);
export type ApprovalVoteDecision = z.infer<typeof ApprovalVoteDecisionSchema>;
export const APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
] as const;
export const ApprovalStatusSchema = z.enum(APPROVAL_STATUSES);
export type ApprovalStatus = z.infer<typeof ApprovalStatusSchema>;
export const ApprovalVoteSchema = z.object({
  personId: ids.PersonIdSchema,
  at: ids.IsoDateTimeSchema,
  decision: ApprovalVoteDecisionSchema,
  note: z.string().optional(),
  security: z.boolean().optional(),
});
export type ApprovalVote = z.infer<typeof ApprovalVoteSchema>;
export const ApprovalSchema = z.object({
  id: ids.ApprovalIdSchema,
  runId: ids.RunIdSchema,
  scope: ApprovalScopeSchema,
  subjectId: z.string(),
  requiredApprovers: z.union([z.literal(1), z.literal(2)]),
  requiresSecurity: z.boolean().optional(),
  approvals: ApprovalVoteSchema.array(),
  status: ApprovalStatusSchema,
  createdAt: ids.IsoDateTimeSchema,
  expiresAt: ids.IsoDateTimeSchema.optional(),
  reason: z.string(),
  requestedBy: ActorSchema,
});
export type Approval = z.infer<typeof ApprovalSchema>;
export const COST_SOURCES = [
  'llm_tokens',
  'acu',
  'premium_request',
  'ci_minutes',
  'seat_amortized',
] as const;
export const CostSourceSchema = z.enum(COST_SOURCES);
export type CostSource = z.infer<typeof CostSourceSchema>;
export const CostEventSchema = z.object({
  id: ids.CostEventIdSchema,
  runId: ids.RunIdSchema,
  source: CostSourceSchema,
  rawUnits: z.number(),
  rawUnit: z.string(),
  usd: z.number(),
  at: ids.IsoDateTimeSchema,
  vendor: AgentVendorSchema,
});
export type CostEvent = z.infer<typeof CostEventSchema>;
export const PROGRESS_KINDS = [
  'test_passed',
  'test_failed',
  'file_changed',
  'plan_step_done',
] as const;
export const ProgressKindSchema = z.enum(PROGRESS_KINDS);
export type ProgressKind = z.infer<typeof ProgressKindSchema>;
export const ProgressEventSchema = z.object({
  id: ids.ProgressEventIdSchema,
  runId: ids.RunIdSchema,
  kind: ProgressKindSchema,
  at: ids.IsoDateTimeSchema,
  detail: z.string().optional(),
});
export type ProgressEvent = z.infer<typeof ProgressEventSchema>;
