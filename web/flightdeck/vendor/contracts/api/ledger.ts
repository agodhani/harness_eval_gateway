import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { ListQuerySchema, paginated } from './common';
export const LedgerCheckpointSchema = z.object({
  signingPublicKey: z.string().optional(),
  seq: z.number().int().nonnegative(),
  hash: z.string(),
  at: z.string(),
  publicKey: z.string(),
  sig: z.string(),
});
export const LEDGER_VERIFY_FAILURE_KINDS = [
  'hash_mismatch',
  'bad_signature',
  'prev_link',
  'seq_gap',
  'key_mismatch',
] as const;
export const LedgerVerifyFailureKindSchema = z.enum(
  LEDGER_VERIFY_FAILURE_KINDS,
);
export type LedgerVerifyFailureKind = z.infer<
  typeof LedgerVerifyFailureKindSchema
>;
export const SOC2_CONTROLS = ['CC8.1', 'CC5.1', 'CC6.1', 'CC7.2'] as const;
export const Soc2ControlSchema = z.enum(SOC2_CONTROLS);
export type Soc2Control = z.infer<typeof Soc2ControlSchema>;
export const ListLedgerQuerySchema = ListQuerySchema.extend({
  subject: z
    .string()
    .refine((value) => {
      const [type, ...id] = value.split(':');
      return (
        e.LedgerSubjectTypeSchema.safeParse(type).success &&
        id.join(':').length > 0
      );
    }, 'Expected subject type:id')
    .optional(),
  type: z.string().optional(),
  actor: z.string().optional(),
  q: z.string().optional(),
});
export type ListLedgerQuery = z.infer<typeof ListLedgerQuerySchema>;
export const ListLedgerResponseSchema = paginated(e.LedgerEntrySchema);
export type ListLedgerResponse = z.infer<typeof ListLedgerResponseSchema>;
export const LedgerVerifyResultSchema = z.object({
  ok: z.boolean(),
  entries: z.number(),
  headSeq: z.number(),
  headHash: z.string(),
  firstBadSeq: z.number().optional(),
  failure: z
    .object({ seq: z.number(), kind: LedgerVerifyFailureKindSchema })
    .optional(),
  verifiedAt: ids.IsoDateTimeSchema,
  publicKeyFingerprint: z.string().optional(),
  checkpoint: LedgerCheckpointSchema.optional(),
  anchored: z.boolean().optional(),
  pinned: z.boolean().optional(),
  pinMatched: z.boolean().optional(),
});
export type LedgerVerifyResult = z.infer<typeof LedgerVerifyResultSchema>;
export const ExportLedgerQuerySchema = z.object({
  from: ids.IsoDateTimeSchema.optional(),
  to: ids.IsoDateTimeSchema.optional(),
  controls: z
    .string()
    .transform((value) => value.split(','))
    .pipe(Soc2ControlSchema.array())
    .optional(),
});
export type ExportLedgerQuery = z.infer<typeof ExportLedgerQuerySchema>;
export const EvidenceExportSchema = z.object({
  generatedAt: ids.IsoDateTimeSchema,
  range: z.object({ from: ids.IsoDateTimeSchema, to: ids.IsoDateTimeSchema }),
  publicKey: z.string(),
  checkpoint: LedgerCheckpointSchema.optional(),
  entries: e.LedgerEntrySchema.array(),
  verification: LedgerVerifyResultSchema,
  approvals: e.ApprovalSchema.array(),
  policyBundles: e.PolicyBundleSchema.array(),
  controlMapping: z
    .object({
      control: Soc2ControlSchema,
      description: z.string(),
      entrySeqs: z.number().array(),
    })
    .array(),
});
export type EvidenceExport = z.infer<typeof EvidenceExportSchema>;
