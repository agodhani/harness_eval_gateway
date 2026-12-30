import { z } from 'zod';
import { parse } from 'yaml';
import {
  AreaTagSchema,
  HttpMethodSchema,
  RiskTierSchema,
  SensitivitySchema,
} from './common';
import {
  AgentKindSchema,
  AgentVendorSchema,
  AutonomyLevelSchema,
} from './entities/agents';
import {
  ActionKindSchema,
  ApprovalModeSchema,
  DecisionEffectSchema,
} from './entities/inflight';
import { EvidenceKindSchema } from './entities/landing';
import { TaintLevelSchema } from './entities/work';

export function oneOrMany<T extends z.ZodTypeAny>(schema: T) {
  return z
    .union([schema.array(), schema])
    .transform<
      z.output<T>[]
    >((value) => (Array.isArray(value) ? value : [value]));
}

export const RuleMatchSchema = z
  .object({
    kind: oneOrMany(ActionKindSchema).optional(),
    target: oneOrMany(z.string()).optional(),
    method: oneOrMany(HttpMethodSchema).optional(),
    taint: oneOrMany(TaintLevelSchema).optional(),
    areaTags: oneOrMany(AreaTagSchema).optional(),
    sensitivity: oneOrMany(SensitivitySchema).optional(),
    vendor: oneOrMany(AgentVendorSchema).optional(),
    agentKind: oneOrMany(AgentKindSchema).optional(),
    autonomyLevel: z
      .union([
        AutonomyLevelSchema,
        z
          .object({
            lte: AutonomyLevelSchema.optional(),
            gte: AutonomyLevelSchema.optional(),
          })
          .strict(),
      ])
      .optional(),
    riskTier: oneOrMany(RiskTierSchema).optional(),
    planApproved: z.boolean().optional(),
    coveredByPlan: z.boolean().optional(),
    outsideWorktree: z.boolean().optional(),
    insideClaimedPaths: z.boolean().optional(),
  })
  .strict();
export type RuleMatch = z.infer<typeof RuleMatchSchema>;

export const PolicyRuleSchema = z
  .object({
    id: z.string(),
    match: RuleMatchSchema,
    effect: DecisionEffectSchema,
    mode: ApprovalModeSchema.optional(),
    reason: z.string().optional(),
  })
  .strict()
  .superRefine((rule, ctx) => {
    if ((rule.effect === 'require_approval') !== (rule.mode !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mode'],
        message: 'Mode is required if and only if effect is require_approval',
      });
    }
  });
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

export const LandingTierSchema = z
  .object({
    maxLines: z.number().int().nonnegative().default(300),
    require: EvidenceKindSchema.array().default([]),
    autoMerge: z.boolean().default(false),
    minAutonomy: AutonomyLevelSchema.optional(),
    reviewers: z.number().int().nonnegative().optional(),
    codeowners: z.boolean().default(false),
  })
  .strict()
  .transform((tier) => ({
    ...tier,
    reviewers: tier.reviewers ?? (tier.autoMerge ? 0 : 1),
  }));
export type LandingTier = z.infer<typeof LandingTierSchema>;

export const ReadinessWeightsSchema = z
  .object({
    has_acceptance_criteria: z.number().default(25),
    scoped_paths: z.number().default(20),
    has_test_plan: z.number().default(15),
    size_ok: z.number().default(10),
    not_sensitive: z.number().default(10),
    no_ambiguity_markers: z.number().default(10),
    owner_reachable: z.number().default(10),
  })
  .strict();
export type ReadinessWeights = z.infer<typeof ReadinessWeightsSchema>;

export const PolicyFileSchema = z
  .object({
    version: z.number().int().min(1),
    defaults: z
      .object({
        egress: z.enum(['deny', 'allow']).default('deny'),
        secrets: z.enum(['deny', 'allow']).default('deny'),
        packages: z
          .object({
            allow: z
              .enum(['registry_snapshot', 'any'])
              .default('registry_snapshot'),
            minAgeDays: z.number().int().default(14),
          })
          .strict()
          .default({}),
      })
      .strict()
      .default({}),
    runway: z
      .object({
        maxUtilization: z.number().min(0).max(1).default(0.85),
        p1BypassRequires: z
          .enum(['em_approval', 'none'])
          .default('em_approval'),
      })
      .strict()
      .default({}),
    readiness: z
      .object({
        minScoreForAgent: z.number().default(60),
        humanOnlyLabels: z
          .string()
          .array()
          .default(['incident', 'refactor-broad', 'security-sensitive']),
        weights: ReadinessWeightsSchema.default({}),
        ambiguityMarkers: z
          .string()
          .array()
          .default(['TBD', 'investigate', 'figure out', '???', 'somehow']),
        maxEstimate: z.number().default(5),
        sensitiveTags: AreaTagSchema.array().default([
          'auth',
          'payments',
          'pii',
        ]),
        planApprovalSensitivities: SensitivitySchema.array().default([
          'critical',
        ]),
      })
      .strict()
      .default({}),
    taint: z
      .object({
        untrustedMcpTools: z
          .string()
          .array()
          .default(['github.get_issue', 'github.get_pr_comments', 'web.fetch']),
        trustedHosts: z.string().array().default([]),
      })
      .strict()
      .default({}),
    budget: z
      .object({
        defaultMaxUsd: z.number().default(15),
        defaultMaxTurnsWithoutProgress: z.number().default(8),
      })
      .strict()
      .default({}),
    overlap: z
      .object({
        duplicateJaccardThreshold: z.number().min(0).max(1).default(0.6),
      })
      .strict()
      .default({}),
    rules: PolicyRuleSchema.array().default([]),
    landing: z
      .object({
        tiers: z
          .object({
            T0_trivial: LandingTierSchema.default({
              maxLines: 30,
              require: ['ci_green'],
              autoMerge: true,
              minAutonomy: 1,
            }),
            T1_low: LandingTierSchema.default({
              maxLines: 150,
              require: ['ci_green', 'tests_run'],
              autoMerge: true,
              minAutonomy: 2,
            }),
            T2_standard: LandingTierSchema.default({
              maxLines: 300,
              require: ['ci_green', 'tests_run', 'preview_url', 'plan_link'],
              reviewers: 1,
            }),
            T3_high: LandingTierSchema.default({
              maxLines: 300,
              require: [
                'ci_green',
                'tests_run',
                'tests_added',
                'preview_url',
                'plan_link',
                'security_scan',
              ],
              reviewers: 1,
              codeowners: true,
            }),
            T4_critical: LandingTierSchema.default({
              maxLines: 200,
              require: [
                'ci_green',
                'tests_run',
                'tests_added',
                'preview_url',
                'plan_link',
                'security_scan',
              ],
              reviewers: 2,
              codeowners: true,
            }),
          })
          .strict()
          .default({}),
        autoMergeSoakMinutes: z.number().default(30),
        separationOfDuties: z
          .object({
            dispatcherCannotApprove: z.boolean().default(true),
            authorAgentCannotReview: z.boolean().default(true),
          })
          .strict()
          .default({}),
      })
      .strict()
      .default({}),
    learning: z
      .object({
        proposeRuleAfter: z
          .object({
            occurrences: z.number().default(3),
            windowDays: z.number().default(14),
          })
          .strict()
          .default({}),
      })
      .strict()
      .default({}),
  })
  .strict();
export type PolicyFile = z.infer<typeof PolicyFileSchema>;

export const DECISION_PRECEDENCE = [
  'deny',
  'two_person',
  'action',
  'plan',
  'allow',
] as const;

export function parsePolicyYaml(yaml: string): PolicyFile {
  let value: unknown;
  try {
    value = parse(yaml);
  } catch (error) {
    throw new z.ZodError([
      {
        code: z.ZodIssueCode.custom,
        path: [],
        message: error instanceof Error ? error.message : 'Invalid YAML',
      },
    ]);
  }
  return PolicyFileSchema.parse(value);
}
