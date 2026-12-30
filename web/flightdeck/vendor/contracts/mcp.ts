import { z } from 'zod';
import * as e from './entities/index';
import * as ids from './ids';
import * as runs from './api/runs';
import {
  TelemetryIngestEnvelopeSchema,
  TelemetryIngestResponseSchema,
} from './api/telemetry';

export const MCP_SERVER_NAME = 'flightdeck';
export const MCP_RESOURCE_RUN_CONTEXT = 'flightdeck://runs/{runId}/context';
export const MCP_PROMPT_PROTOCOL = 'flightdeck-protocol';
export const FLIGHTDECK_PROTOCOL_TEXT =
  'Call claim_task to start, then get_run_context, get_repo_context and submit_plan. Await any required approval and an executing run before actions. Before every side effect call preflight_action and obey its decision; report results with report_action using the authorized preflight actionId, including error or skipped results. Report cost and progress throughout the run, check_overlap before widening scope, then submit_change with evidence. Use get_run_status and await_approval while blocked; never bypass a denial.';
const runInput = z.object({ runId: ids.RunIdSchema });
export const RunContextSchema = z.object({
  repoContext: z
    .object({
      repoId: ids.RepoIdSchema,
      hints: z.string().array(),
      estimate: e.RepoContextPackSchema.shape.estimate,
    })
    .optional(),
  run: e.RunSchema,
  ticket: e.TicketSchema,
  acceptanceCriteria: z.string().array(),
  claims: e.ClaimSchema.array(),
  contextRules: e.ContextRuleSchema.array(),
  policySummary: z.object({
    version: z.number(),
    sha256: z.string(),
    highlights: z.string().array(),
    allowedEgressHosts: z.string().array(),
    tierRequirements: z.object({
      T0_trivial: e.EvidenceKindSchema.array(),
      T1_low: e.EvidenceKindSchema.array(),
      T2_standard: e.EvidenceKindSchema.array(),
      T3_high: e.EvidenceKindSchema.array(),
      T4_critical: e.EvidenceKindSchema.array(),
    }),
  }),
  budget: e.BudgetSchema,
});
export type RunContext = z.infer<typeof RunContextSchema>;
export const ClaimTaskInputSchema = z.object({
  ticketKey: z.string().optional(),
  agentId: ids.AgentIdSchema,
});
export type ClaimTaskInput = z.infer<typeof ClaimTaskInputSchema>;
export const ClaimTaskOutputSchema = z.object({
  runId: ids.RunIdSchema,
  state: e.RunStateSchema,
  queuePosition: z.number().optional(),
});
export type ClaimTaskOutput = z.infer<typeof ClaimTaskOutputSchema>;
export const GetRunContextInputSchema = runInput;
export const GetRepoContextInputSchema = runInput;
export type GetRepoContextInput = z.infer<typeof GetRepoContextInputSchema>;
export type GetRunContextInput = z.infer<typeof GetRunContextInputSchema>;
export const SubmitPlanInputSchema = runs.SubmitPlanBodySchema.extend(
  runInput.shape,
);
export type SubmitPlanInput = z.infer<typeof SubmitPlanInputSchema>;
export const SubmitPlanOutputSchema = runs.SubmitPlanResponseSchema.omit({
  plan: true,
});
export type SubmitPlanOutput = z.infer<typeof SubmitPlanOutputSchema>;
export const PreflightActionInputSchema = runs.PreflightActionBodySchema.extend(
  runInput.shape,
);
export type PreflightActionInput = z.infer<typeof PreflightActionInputSchema>;
export const PreflightActionOutputSchema =
  runs.PreflightActionResponseSchema.omit({ approvalId: true });
export type PreflightActionOutput = z.infer<typeof PreflightActionOutputSchema>;
export const ReportActionInputSchema = runs.ReportActionBodySchema.extend(
  runInput.shape,
);
export type ReportActionInput = z.infer<typeof ReportActionInputSchema>;
export const ReportProgressInputSchema = runs.ReportProgressBodySchema.extend(
  runInput.shape,
);
export type ReportProgressInput = z.infer<typeof ReportProgressInputSchema>;
export const ReportCostInputSchema = runs.ReportCostBodySchema.extend(
  runInput.shape,
);
export type ReportCostInput = z.infer<typeof ReportCostInputSchema>;
export const CheckOverlapInputSchema = runInput.extend({
  paths: z.string().array(),
  symbols: z.string().array(),
});
export type CheckOverlapInput = z.infer<typeof CheckOverlapInputSchema>;
export const CheckOverlapOutputSchema = z.object({
  overlaps: e.OverlapSchema.array(),
});
export type CheckOverlapOutput = z.infer<typeof CheckOverlapOutputSchema>;
export const SubmitChangeInputSchema = runs.SubmitChangeBodySchema.pick({
  branch: true,
  files: true,
  prUrl: true,
  prNumber: true,
  evidence: true,
}).extend(runInput.shape);
export type SubmitChangeInput = z.infer<typeof SubmitChangeInputSchema>;
export const SubmitChangeOutputSchema = runs.SubmitChangeResponseSchema.pick({
  tier: true,
  lane: true,
  missing: true,
});
export type SubmitChangeOutput = z.infer<typeof SubmitChangeOutputSchema>;
export const AwaitApprovalInputSchema = runInput.extend({
  approvalId: ids.ApprovalIdSchema,
  timeoutSec: z.number().int().min(1).max(300).default(60),
});
export type AwaitApprovalInput = z.infer<typeof AwaitApprovalInputSchema>;
export const AwaitApprovalOutputSchema = z.object({
  status: e.ApprovalStatusSchema,
  decidedBy: ids.PersonIdSchema.array().optional(),
});
export type AwaitApprovalOutput = z.infer<typeof AwaitApprovalOutputSchema>;
export const GetRunStatusInputSchema = runInput;
export type GetRunStatusInput = z.infer<typeof GetRunStatusInputSchema>;
export const GetRunStatusOutputSchema = z.object({
  state: e.RunStateSchema,
  pendingApprovals: e.ApprovalSchema.array(),
  budget: e.BudgetSchema,
});
export type GetRunStatusOutput = z.infer<typeof GetRunStatusOutputSchema>;
export const MCP_TOOLS = {
  get_repo_context: {
    name: 'get_repo_context',
    description: 'Read repository knowledge for an owned run.',
    input: GetRepoContextInputSchema,
    output: e.RepoContextPackSchema,
  },
  report_telemetry: {
    name: 'report_telemetry',
    description:
      'Report run telemetry spans with per-item validation and ownership checks.',
    input: TelemetryIngestEnvelopeSchema,
    output: TelemetryIngestResponseSchema,
  },
  claim_task: {
    name: 'claim_task',
    description: 'Claim a ticket and start a governed run.',
    input: ClaimTaskInputSchema,
    output: ClaimTaskOutputSchema,
  },
  get_run_context: {
    name: 'get_run_context',
    description: 'Fetch the run, scoped context and policy summary.',
    input: GetRunContextInputSchema,
    output: RunContextSchema,
  },
  submit_plan: {
    name: 'submit_plan',
    description: 'Submit a plan for automatic or human approval.',
    input: SubmitPlanInputSchema,
    output: SubmitPlanOutputSchema,
  },
  preflight_action: {
    name: 'preflight_action',
    description: 'Request a policy decision before an action.',
    input: PreflightActionInputSchema,
    output: PreflightActionOutputSchema,
  },
  report_action: {
    name: 'report_action',
    description: 'Record an executed action and its result.',
    input: ReportActionInputSchema,
    output: runs.ReportActionResponseSchema,
  },
  report_progress: {
    name: 'report_progress',
    description: 'Report meaningful progress.',
    input: ReportProgressInputSchema,
    output: runs.ReportProgressResponseSchema,
  },
  report_cost: {
    name: 'report_cost',
    description: 'Report raw billable usage.',
    input: ReportCostInputSchema,
    output: runs.ReportCostResponseSchema,
  },
  check_overlap: {
    name: 'check_overlap',
    description: 'Check for conflicts before expanding scope.',
    input: CheckOverlapInputSchema,
    output: CheckOverlapOutputSchema,
  },
  submit_change: {
    name: 'submit_change',
    description: 'Submit a change with evidence for landing.',
    input: SubmitChangeInputSchema,
    output: SubmitChangeOutputSchema,
  },
  await_approval: {
    name: 'await_approval',
    description: 'Wait for a pending approval decision.',
    input: AwaitApprovalInputSchema,
    output: AwaitApprovalOutputSchema,
  },
  get_run_status: {
    name: 'get_run_status',
    description: 'Read lifecycle state, approvals and budget.',
    input: GetRunStatusInputSchema,
    output: GetRunStatusOutputSchema,
  },
} as const;
export type McpToolName = keyof typeof MCP_TOOLS;
