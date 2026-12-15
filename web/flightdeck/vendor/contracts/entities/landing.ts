import { z } from 'zod';
import * as ids from '../ids';
import { RiskTierSchema } from '../common';
export const AUTHOR_TYPES = ['agent', 'human'] as const;
export const AuthorTypeSchema = z.enum(AUTHOR_TYPES);
export type AuthorType = z.infer<typeof AuthorTypeSchema>;
export const CI_STATUSES = ['pending', 'green', 'red'] as const;
export const CiStatusSchema = z.enum(CI_STATUSES);
export type CiStatus = z.infer<typeof CiStatusSchema>;
export const DiffHunkSchema = z.object({
  header: z.string(),
  lines: z
    .string()
    .regex(/^[ +-]/, 'Diff lines start with space, + or -')
    .array(),
});
export type DiffHunk = z.infer<typeof DiffHunkSchema>;
export const ChangedFileSchema = z.object({
  path: z.string(),
  additions: z.number(),
  deletions: z.number(),
  riskTier: RiskTierSchema.optional(),
  /** Representative unified-diff excerpt; optional preview only. */
  hunks: DiffHunkSchema.array().optional(),
});
export type ChangedFile = z.infer<typeof ChangedFileSchema>;
export const AddedDependencySchema = z.object({
  name: z.string(),
  version: z.string(),
  ageDays: z.number(),
  exists: z.boolean(),
});
export type AddedDependency = z.infer<typeof AddedDependencySchema>;
export const ChangeSetSchema = z
  .object({
    id: ids.ChangeSetIdSchema,
    runId: ids.RunIdSchema.optional(),
    repoId: ids.RepoIdSchema,
    branch: z.string(),
    prNumber: z.number().optional(),
    prUrl: z.string().optional(),
    files: ChangedFileSchema.array(),
    stackParentId: ids.ChangeSetIdSchema.optional(),
    touchesCi: z.boolean(),
    depsAdded: AddedDependencySchema.array(),
    title: z.string(),
    authorType: AuthorTypeSchema,
    authorId: z.union([ids.AgentIdSchema, ids.PersonIdSchema]),
    /** Measured/estimated human author effort, excluding review. */
    authorMinutes: z.number().nonnegative().optional(),
    ciStatus: CiStatusSchema,
    previewUrl: z.string().optional(),
    createdAt: ids.IsoDateTimeSchema,
    mergedAt: ids.IsoDateTimeSchema.optional(),
    revertedAt: ids.IsoDateTimeSchema.optional(),
  })
  .refine(
    (v) =>
      v.authorId.startsWith(v.authorType === 'agent' ? 'agent_' : 'person_'),
    'Author ID must match author type',
  );
export type ChangeSet = z.infer<typeof ChangeSetSchema>;
export const EVIDENCE_KINDS = [
  'tests_run',
  'tests_added',
  'preview_url',
  'screenshot',
  'plan_link',
  'ruled_out',
  'ci_green',
  'security_scan',
] as const;
export const EvidenceKindSchema = z.enum(EVIDENCE_KINDS);
export type EvidenceKind = z.infer<typeof EvidenceKindSchema>;
export const EVIDENCE_SOURCES = ['ledger', 'agent', 'ci'] as const;
export const EvidenceSourceSchema = z.enum(EVIDENCE_SOURCES);
export type EvidenceSource = z.infer<typeof EvidenceSourceSchema>;
export const EvidenceItemSchema = z.object({
  kind: EvidenceKindSchema,
  value: z.string(),
  source: EvidenceSourceSchema,
  verified: z.boolean(),
  ledgerSeq: z.number().int().nonnegative().optional(),
});
export type EvidenceItem = z.infer<typeof EvidenceItemSchema>;
export const EvidenceSchema = z.object({
  changeSetId: ids.ChangeSetIdSchema,
  items: EvidenceItemSchema.array(),
  verifiedFromLedger: z.boolean(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;
export const RISK_FACTOR_KEYS = [
  'diff_size',
  'path_sensitivity',
  'area_tags',
  'taint',
  'touches_ci',
  'new_dependencies',
  'young_dependency',
  'overlap_warn',
  'no_rollback',
  'no_feature_flags',
  'low_acceptance_rate',
  'new_agent',
  'author_agent',
] as const;
export const RiskFactorKeySchema = z.enum(RISK_FACTOR_KEYS);
export type RiskFactorKey = z.infer<typeof RiskFactorKeySchema>;
export const RISK_TIER_THRESHOLDS = {
  T0_trivial: 15,
  T1_low: 35,
  T2_standard: 60,
  T3_high: 80,
} as const;
export const RiskFactorSchema = z.object({
  key: RiskFactorKeySchema,
  weight: z.number(),
  detail: z.string(),
});
export type RiskFactor = z.infer<typeof RiskFactorSchema>;
export const RiskAssessmentSchema = z.object({
  changeSetId: ids.ChangeSetIdSchema,
  tier: RiskTierSchema,
  score: z.number(),
  factors: RiskFactorSchema.array(),
});
export type RiskAssessment = z.infer<typeof RiskAssessmentSchema>;
export const LANES = [
  'auto_merge',
  'standard',
  'high_risk',
  'triage',
  'bounced',
] as const;
export const LaneSchema = z.enum(LANES);
export type Lane = z.infer<typeof LaneSchema>;
export const GateResultSchema = z.object({
  changeSetId: ids.ChangeSetIdSchema,
  passed: z.boolean(),
  missing: z.string().array(),
  lane: LaneSchema,
  at: ids.IsoDateTimeSchema,
  reasons: z.string().array(),
  splitRequired: z.boolean(),
});
export type GateResult = z.infer<typeof GateResultSchema>;
export const REVIEW_OUTCOMES = [
  'approved',
  'changes_requested',
  'rejected',
] as const;
export const ReviewOutcomeSchema = z.enum(REVIEW_OUTCOMES);
export type ReviewOutcome = z.infer<typeof ReviewOutcomeSchema>;
export const ReviewAssignmentSchema = z.object({
  id: ids.ReviewAssignmentIdSchema,
  changeSetId: ids.ChangeSetIdSchema,
  reviewerId: ids.PersonIdSchema,
  estMinutes: z.number(),
  assignedAt: ids.IsoDateTimeSchema,
  firstResponseAt: ids.IsoDateTimeSchema.optional(),
  completedAt: ids.IsoDateTimeSchema.optional(),
  outcome: ReviewOutcomeSchema.optional(),
});
export type ReviewAssignment = z.infer<typeof ReviewAssignmentSchema>;
export const REVIEW_COMMENT_CATEGORIES = [
  'wrong_pattern',
  'missing_test',
  'style',
  'security',
  'scope_creep',
] as const;
export const ReviewCommentCategorySchema = z.enum(REVIEW_COMMENT_CATEGORIES);
export type ReviewCommentCategory = z.infer<typeof ReviewCommentCategorySchema>;
export const ReviewCommentSchema = z.object({
  id: ids.ReviewCommentIdSchema,
  changeSetId: ids.ChangeSetIdSchema,
  reviewerId: ids.PersonIdSchema,
  body: z.string(),
  path: z.string().optional(),
  category: ReviewCommentCategorySchema.optional(),
  at: ids.IsoDateTimeSchema,
});
export type ReviewComment = z.infer<typeof ReviewCommentSchema>;
