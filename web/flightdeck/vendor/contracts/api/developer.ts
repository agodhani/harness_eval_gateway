import { z } from 'zod';
import * as ids from '../ids';
import {
  AreaTagSchema,
  HttpMethodSchema,
  RiskTierSchema,
  SensitivitySchema,
} from '../common';
import {
  AgentKindSchema,
  AgentVendorSchema,
  AutonomyLevelSchema,
} from '../entities/agents';
import { RunStateSchema, TaintLevelSchema } from '../entities/work';
import {
  ActionKindSchema,
  CostSourceSchema,
  DecisionSchema,
} from '../entities/inflight';
import { CiStatusSchema, LaneSchema } from '../entities/landing';

export const CostBySourceSchema = z.record(CostSourceSchema, z.number());
export type CostBySource = z.infer<typeof CostBySourceSchema>;

export const DeveloperRunSchema = z.object({
  id: ids.RunIdSchema,
  ticketId: ids.TicketIdSchema,
  ticketTitle: z.string(),
  agentId: ids.AgentIdSchema,
  agentName: z.string(),
  model: z.string(),
  repoId: ids.RepoIdSchema.optional(),
  state: RunStateSchema,
  active: z.boolean(),
  held: z.boolean(),
  holdReason: z.string().optional(),
  costUsd: z.number(),
  budgetUsd: z.number(),
  createdAt: ids.IsoDateTimeSchema,
  updatedAt: ids.IsoDateTimeSchema,
});
export type DeveloperRun = z.infer<typeof DeveloperRunSchema>;

export const HOLD_KINDS = [
  'policy_approval',
  'plan_approval',
  'land_approval',
  'gate_missing_evidence',
  'bounced',
  'budget_paused',
  'blocked',
] as const;
export const HoldKindSchema = z.enum(HOLD_KINDS);
export type HoldKind = z.infer<typeof HoldKindSchema>;

export const DeveloperHoldSchema = z.object({
  runId: ids.RunIdSchema,
  kind: HoldKindSchema,
  headline: z.string(),
  ruleId: z.string().optional(),
  approvalId: ids.ApprovalIdSchema.optional(),
  since: ids.IsoDateTimeSchema,
  needsMe: z.boolean(),
});
export type DeveloperHold = z.infer<typeof DeveloperHoldSchema>;

export const DeveloperLandingSchema = z.object({
  changeSetId: ids.ChangeSetIdSchema,
  runId: ids.RunIdSchema.optional(),
  repoId: ids.RepoIdSchema,
  title: z.string(),
  prUrl: z.string().optional(),
  ciStatus: CiStatusSchema,
  lane: LaneSchema.optional(),
  passed: z.boolean().optional(),
  missing: z.string().array(),
  mergedAt: ids.IsoDateTimeSchema.optional(),
});
export type DeveloperLanding = z.infer<typeof DeveloperLandingSchema>;

export const DeveloperTipSchema = z.object({
  id: z.string(),
  text: z.string(),
  href: z.string().optional(),
});
export type DeveloperTip = z.infer<typeof DeveloperTipSchema>;

export const DeveloperMeQuerySchema = z.object({
  person: ids.PersonIdSchema.optional(),
});
export type DeveloperMeQuery = z.infer<typeof DeveloperMeQuerySchema>;
export const DeveloperMeResponseSchema = z.object({
  personId: ids.PersonIdSchema,
  personName: z.string(),
  generatedAt: ids.IsoDateTimeSchema,
  runs: DeveloperRunSchema.array(),
  holds: DeveloperHoldSchema.array(),
  landing: DeveloperLandingSchema.array(),
  spend: z.object({
    weekUsd: z.number(),
    monthUsd: z.number(),
    activeUsd: z.number(),
    bySource: CostBySourceSchema,
  }),
  tips: DeveloperTipSchema.array(),
});
export type DeveloperMeResponse = z.infer<typeof DeveloperMeResponseSchema>;

export const RunIdParamsSchema = z.object({ id: ids.RunIdSchema });
export const WhyReasonSchema = z.object({
  kind: HoldKindSchema,
  message: z.string(),
  ruleId: z.string().optional(),
  actionId: ids.ActionIdSchema.optional(),
  approvalId: ids.ApprovalIdSchema.optional(),
  at: ids.IsoDateTimeSchema,
});
export type WhyReason = z.infer<typeof WhyReasonSchema>;
export const RunWhyResponseSchema = z.object({
  runId: ids.RunIdSchema,
  state: RunStateSchema,
  held: z.boolean(),
  headline: z.string(),
  reasons: WhyReasonSchema.array(),
  missingEvidence: z.string().array(),
  lane: LaneSchema.optional(),
  fixes: z.string().array(),
});
export type RunWhyResponse = z.infer<typeof RunWhyResponseSchema>;

export const DeveloperCostQuerySchema = z
  .object({
    run: ids.RunIdSchema.optional(),
    repo: ids.RepoIdSchema.optional(),
    person: ids.PersonIdSchema.optional(),
    days: z.coerce.number().int().min(1).max(365).default(30),
  })
  .refine(
    (q) => [q.run, q.repo, q.person].filter(Boolean).length <= 1,
    'Choose at most one of run, repo or person',
  );
export type DeveloperCostQuery = z.infer<typeof DeveloperCostQuerySchema>;
export const DeveloperCostResponseSchema = z.object({
  scope: z.object({
    kind: z.enum(['run', 'repo', 'person']),
    id: z.string(),
    label: z.string().optional(),
  }),
  days: z.number().int(),
  totalUsd: z.number(),
  bySource: CostBySourceSchema,
  runs: z
    .object({
      runId: ids.RunIdSchema,
      ticketTitle: z.string(),
      state: RunStateSchema,
      usd: z.number(),
    })
    .array(),
});
export type DeveloperCostResponse = z.infer<typeof DeveloperCostResponseSchema>;

/** Serializable mirror of `PolicyActionContext` for recorded actions. */
export const PolicyActionContextSchema = z.object({
  action: z.object({
    kind: ActionKindSchema,
    target: z.string(),
    method: HttpMethodSchema.optional(),
    meta: z.record(z.unknown()),
    outsideWorktree: z.boolean(),
    package: z
      .object({
        name: z.string(),
        version: z.string().optional(),
        exists: z.boolean(),
        ageDays: z.number().optional(),
      })
      .optional(),
  }),
  run: z.object({
    id: z.string(),
    taint: TaintLevelSchema,
    claimedPaths: z.string().array(),
    repoId: z.string(),
  }),
  agent: z.object({
    id: z.string(),
    vendor: AgentVendorSchema,
    kind: AgentKindSchema,
    autonomyLevel: AutonomyLevelSchema,
  }),
  areas: z
    .object({
      id: z.string(),
      sensitivity: SensitivitySchema,
      tags: AreaTagSchema.array(),
    })
    .array(),
  riskTier: RiskTierSchema.optional(),
  plan: z
    .object({ approved: z.boolean(), coversAction: z.boolean() })
    .optional(),
});
export const RunReplayInputSchema = z.object({
  runId: ids.RunIdSchema,
  policy: z.object({ version: z.number(), yaml: z.string() }),
  steps: z
    .object({
      actionId: ids.ActionIdSchema,
      at: ids.IsoDateTimeSchema,
      ctx: PolicyActionContextSchema,
      recorded: DecisionSchema,
      /** No preflight context was recorded (seeded/imported); rebuilt from run state. */
      reconstructed: z.boolean().optional(),
    })
    .array(),
});
export type RunReplayInput = z.infer<typeof RunReplayInputSchema>;
export const ReplayStepResultSchema = z.object({
  actionId: ids.ActionIdSchema,
  at: ids.IsoDateTimeSchema,
  kind: ActionKindSchema,
  target: z.string(),
  recorded: DecisionSchema,
  replayed: DecisionSchema,
  changed: z.boolean(),
  reconstructed: z.boolean().optional(),
  /** The recorded decision's rule is not in the replay policy. */
  recordedRuleMissing: z.boolean().optional(),
});
export const RunReplayResultSchema = z.object({
  runId: ids.RunIdSchema,
  policyVersion: z.number(),
  steps: ReplayStepResultSchema.array(),
  changed: z.number().int(),
  summary: z.object({
    newlyDenied: z.number().int(),
    newlyHeld: z.number().int(),
    newlyAllowed: z.number().int(),
  }),
  digest: z.string(),
});
export type RunReplayResult = z.infer<typeof RunReplayResultSchema>;

export const DigestQuerySchema = z.object({
  person: ids.PersonIdSchema.optional(),
  weekStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});
export type DigestQuery = z.infer<typeof DigestQuerySchema>;
export const DeveloperDigestSchema = z.object({
  personId: ids.PersonIdSchema,
  personName: z.string(),
  weekStart: z.string(),
  weekEnd: z.string(),
  runs: z.object({
    started: z.number().int(),
    active: z.number().int(),
    merged: z.number().int(),
    bounced: z.number().int(),
    abandoned: z.number().int(),
  }),
  merges: z
    .object({
      changeSetId: ids.ChangeSetIdSchema,
      title: z.string(),
      prUrl: z.string().optional(),
      mergedAt: ids.IsoDateTimeSchema,
    })
    .array(),
  holds: z.object({
    count: z.number().int(),
    byKind: z.record(HoldKindSchema, z.number().int()),
    topRules: z.object({ ruleId: z.string(), count: z.number().int() }).array(),
  }),
  waste: z.object({
    available: z.boolean(),
    wastedUsd: z.number(),
    wastedTokens: z.number(),
    findings: z.number().int(),
    topKinds: z.object({ kind: z.string(), count: z.number().int() }).array(),
  }),
  cost: z.object({
    totalUsd: z.number(),
    prevWeekUsd: z.number(),
    bySource: CostBySourceSchema,
    perMergeUsd: z.number().optional(),
  }),
  highlights: z.string().array(),
  markdown: z.string(),
});
export type DeveloperDigest = z.infer<typeof DeveloperDigestSchema>;
export const SendDigestBodySchema = z.object({
  sink: z.literal('slack'),
  weekStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  channel: z.string().min(1).max(80).optional(),
});
export type SendDigestBody = z.infer<typeof SendDigestBodySchema>;
export const SendDigestResponseSchema = z.object({
  sink: z.literal('slack'),
  delivered: z.boolean(),
  stub: z.literal(true),
  channel: z.string(),
  preview: z.string(),
});
export type SendDigestResponse = z.infer<typeof SendDigestResponseSchema>;

export const RepoHealthParamsSchema = z.object({ repoId: ids.RepoIdSchema });
export const RepoHealthQuerySchema = z.object({
  windowDays: z.coerce.number().int().min(1).max(365).default(30),
});
export type RepoHealthQuery = z.infer<typeof RepoHealthQuerySchema>;
export const RepoHealthResponseSchema = z.object({
  repoId: ids.RepoIdSchema,
  repoName: z.string(),
  windowDays: z.number().int(),
  generatedAt: ids.IsoDateTimeSchema,
  agentRuns: z.number().int(),
  finished: z.number().int(),
  merged: z.number().int(),
  bounced: z.number().int(),
  reverted: z.number().int(),
  abandoned: z.number().int(),
  successRate: z.number().nullable(),
  reviewLatency: z.object({
    samples: z.number().int(),
    medianMinutes: z.number().nullable(),
    p90Minutes: z.number().nullable(),
  }),
  strugglingFiles: z
    .object({
      path: z.string(),
      runs: z.number().int(),
      failures: z.number().int(),
    })
    .array(),
  strugglingServices: z
    .object({
      areaId: ids.ServiceAreaIdSchema,
      name: z.string(),
      runs: z.number().int(),
      failures: z.number().int(),
      successRate: z.number().nullable(),
    })
    .array(),
  flakyTests: z
    .object({
      name: z.string(),
      failures: z.number().int(),
      passes: z.number().int(),
    })
    .array(),
});
export type RepoHealthResponse = z.infer<typeof RepoHealthResponseSchema>;
