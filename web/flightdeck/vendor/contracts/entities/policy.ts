import { z } from 'zod';
import * as ids from '../ids';
export const POLICY_BUNDLE_STATUSES = [
  'draft',
  'active',
  'superseded',
] as const;
export const PolicyBundleStatusSchema = z.enum(POLICY_BUNDLE_STATUSES);
export type PolicyBundleStatus = z.infer<typeof PolicyBundleStatusSchema>;
export const PolicyBundleSchema = z.object({
  id: ids.PolicyBundleIdSchema,
  version: z.number(),
  yaml: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  activatedBy: ids.PersonIdSchema.nullable(),
  activatedAt: ids.IsoDateTimeSchema.nullable(),
  status: PolicyBundleStatusSchema,
});
export type PolicyBundle = z.infer<typeof PolicyBundleSchema>;
