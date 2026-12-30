import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { PolicyFileSchema } from '../policy-file';
export const GetPolicyResponseSchema = z.object({
  active: e.PolicyBundleSchema,
  parsed: PolicyFileSchema,
  drafts: e.PolicyBundleSchema.array(),
});
export type GetPolicyResponse = z.infer<typeof GetPolicyResponseSchema>;
export const SavePolicyDraftBodySchema = z.object({ yaml: z.string() });
export type SavePolicyDraftBody = z.infer<typeof SavePolicyDraftBodySchema>;
export const SavePolicyDraftResponseSchema = z.object({
  bundle: e.PolicyBundleSchema,
  errors: z
    .object({ path: z.string(), message: z.string() })
    .array()
    .optional(),
});
export type SavePolicyDraftResponse = z.infer<
  typeof SavePolicyDraftResponseSchema
>;
export const SimulatePolicyBodySchema = SavePolicyDraftBodySchema.extend({
  days: z.number().int().min(1).default(14),
});
export type SimulatePolicyBody = z.infer<typeof SimulatePolicyBodySchema>;
export const PolicySimulationResultSchema = z.object({
  baseVersion: z.number(),
  days: z.number(),
  totals: z.object({
    newlyBlocked: z.number(),
    newlyApprovalGated: z.number(),
    newlyAllowed: z.number(),
    unchanged: z.number(),
  }),
  changes: z
    .object({
      ledgerSeq: z.number(),
      runId: ids.RunIdSchema,
      actionId: ids.ActionIdSchema,
      kind: e.ActionKindSchema,
      target: z.string(),
      before: e.DecisionSchema,
      after: e.DecisionSchema,
    })
    .array(),
});
export type PolicySimulationResult = z.infer<
  typeof PolicySimulationResultSchema
>;
export const ActivatePolicyBodySchema = z.object({
  bundleId: ids.PolicyBundleIdSchema,
});
export type ActivatePolicyBody = z.infer<typeof ActivatePolicyBodySchema>;
export const ActivatePolicyResponseSchema = z.object({
  bundle: e.PolicyBundleSchema.optional(),
  approvalId: ids.ApprovalIdSchema.optional(),
});
export type ActivatePolicyResponse = z.infer<
  typeof ActivatePolicyResponseSchema
>;
