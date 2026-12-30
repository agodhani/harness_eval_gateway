import { z } from 'zod';
import * as ids from '../ids';
import { RiskTierSchema } from '../common';
import { ActionKindSchema } from './inflight';
export const TICKET_SOURCES = ['seed', 'linear', 'jira', 'github'] as const;
export const TicketSourceSchema = z.enum(TICKET_SOURCES);
export type TicketSource = z.infer<typeof TicketSourceSchema>;
export const TicketPrioritySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export type TicketPriority = z.infer<typeof TicketPrioritySchema>;
export const TicketSchema = z.object({
  id: ids.TicketIdSchema,
  externalKey: z.string(),
  source: TicketSourceSchema,
  title: z.string(),
  body: z.string(),
  acceptanceCriteria: z.string().array(),
  labels: z.string().array(),
  teamId: ids.TeamIdSchema,
  estimate: z.number().optional(),
  linkedPaths: z.string().array(),
  priority: TicketPrioritySchema,
});
export type Ticket = z.infer<typeof TicketSchema>;
export const READINESS_CHECK_KEYS = [
  'has_acceptance_criteria',
  'scoped_paths',
  'has_test_plan',
  'size_ok',
  'not_sensitive',
  'no_ambiguity_markers',
  'owner_reachable',
] as const;
export const ReadinessCheckKeySchema = z.enum(READINESS_CHECK_KEYS);
export type ReadinessCheckKey = z.infer<typeof ReadinessCheckKeySchema>;
export const ELIGIBILITIES = [
  'agent_ok',
  'agent_with_plan_approval',
  'human_only',
] as const;
export const EligibilitySchema = z.enum(ELIGIBILITIES);
export type Eligibility = z.infer<typeof EligibilitySchema>;
export const ReadinessCheckSchema = z.object({
  key: ReadinessCheckKeySchema,
  passed: z.boolean(),
  weight: z.number(),
  hint: z.string(),
});
export type ReadinessCheck = z.infer<typeof ReadinessCheckSchema>;
export const ReadinessSchema = z.object({
  ticketId: ids.TicketIdSchema,
  score: z.number().min(0).max(100),
  checks: ReadinessCheckSchema.array(),
  eligibility: EligibilitySchema,
  reasons: z.string().array(),
  computedAt: ids.IsoDateTimeSchema,
});
export type Readiness = z.infer<typeof ReadinessSchema>;
export const RUN_STATES = [
  'queued_for_runway',
  'preflight',
  'blocked',
  'dispatched',
  'planning',
  'awaiting_plan_approval',
  'executing',
  'paused',
  'submitted',
  'landing',
  'in_review',
  'auto_merge_pending',
  'bounced',
  'merged',
  'abandoned',
  'deployed',
  'reverted',
] as const;
export const RunStateSchema = z.enum(RUN_STATES);
export type RunState = z.infer<typeof RunStateSchema>;
export const TAINT_LEVELS = ['clean', 'untrusted_read'] as const;
export const TaintLevelSchema = z.enum(TAINT_LEVELS);
export type TaintLevel = z.infer<typeof TaintLevelSchema>;
export const TAINT_SOURCE_KINDS = [
  'public_issue',
  'web',
  'mcp_output',
  'dependency_readme',
  'pr_comment_external',
] as const;
export const TaintSourceKindSchema = z.enum(TAINT_SOURCE_KINDS);
export type TaintSourceKind = z.infer<typeof TaintSourceKindSchema>;
export const TaintSourceSchema = z.object({
  at: ids.IsoDateTimeSchema,
  kind: TaintSourceKindSchema,
  ref: z.string(),
});
export type TaintSource = z.infer<typeof TaintSourceSchema>;
export const TaintSchema = z.object({
  level: TaintLevelSchema,
  sources: TaintSourceSchema.array(),
});
export type Taint = z.infer<typeof TaintSchema>;
export const BudgetSchema = z.object({
  maxUsd: z.number(),
  spentUsd: z.number(),
  maxTurnsWithoutProgress: z.number(),
  turnsWithoutProgress: z.number(),
});
export type Budget = z.infer<typeof BudgetSchema>;
export const RunSchema = z.object({
  id: ids.RunIdSchema,
  ticketId: ids.TicketIdSchema,
  agentId: ids.AgentIdSchema,
  dispatchedBy: ids.PersonIdSchema,
  model: z.string(),
  state: RunStateSchema,
  riskTier: RiskTierSchema.optional(),
  taint: TaintSchema,
  budget: BudgetSchema,
  planId: ids.PlanIdSchema.optional(),
  changeSetId: ids.ChangeSetIdSchema.optional(),
  createdAt: ids.IsoDateTimeSchema,
  updatedAt: ids.IsoDateTimeSchema,
});
export type Run = z.infer<typeof RunSchema>;
export const PlanStepSchema = z.object({
  summary: z.string(),
  paths: z.string().array(),
  actionKinds: ActionKindSchema.array(),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;
export const PlanSchema = z.object({
  id: ids.PlanIdSchema,
  runId: ids.RunIdSchema,
  steps: PlanStepSchema.array(),
  submittedAt: ids.IsoDateTimeSchema,
  approvedBy: ids.PersonIdSchema.optional(),
  approvedAt: ids.IsoDateTimeSchema.optional(),
});
export type Plan = z.infer<typeof PlanSchema>;
export const CLAIM_KINDS = ['ticket', 'path', 'symbol'] as const;
export const ClaimKindSchema = z.enum(CLAIM_KINDS);
export type ClaimKind = z.infer<typeof ClaimKindSchema>;
export const ClaimSchema = z
  .object({
    id: ids.ClaimIdSchema,
    runId: ids.RunIdSchema.optional(),
    personId: ids.PersonIdSchema.optional(),
    kind: ClaimKindSchema,
    target: z.string(),
    active: z.boolean(),
    createdAt: ids.IsoDateTimeSchema,
    releasedAt: ids.IsoDateTimeSchema.optional(),
  })
  .refine(
    (value) => (value.runId !== undefined) !== (value.personId !== undefined),
    'Exactly one claim holder is required',
  );
export type Claim = z.infer<typeof ClaimSchema>;
export const OVERLAP_KINDS = [
  'duplicate_ticket',
  'path',
  'symbol_dependency',
] as const;
export const OverlapKindSchema = z.enum(OVERLAP_KINDS);
export type OverlapKind = z.infer<typeof OverlapKindSchema>;
export const OVERLAP_SEVERITIES = ['info', 'warn', 'block'] as const;
export const OverlapSeveritySchema = z.enum(OVERLAP_SEVERITIES);
export type OverlapSeverity = z.infer<typeof OverlapSeveritySchema>;
export const OVERLAP_RESOLUTIONS = [
  'proceed',
  'cancel',
  'merge_tasks',
] as const;
export const OverlapResolutionSchema = z.enum(OVERLAP_RESOLUTIONS);
export type OverlapResolution = z.infer<typeof OverlapResolutionSchema>;
export const OverlapSchema = z.object({
  id: ids.OverlapIdSchema,
  claimA: ids.ClaimIdSchema,
  claimB: ids.ClaimIdSchema,
  kind: OverlapKindSchema,
  severity: OverlapSeveritySchema,
  resolution: OverlapResolutionSchema.optional(),
  detail: z.string().optional(),
  createdAt: ids.IsoDateTimeSchema,
  resolvedBy: ids.PersonIdSchema.optional(),
});
export type Overlap = z.infer<typeof OverlapSchema>;
