import { z } from 'zod';
import {
  AgentIdSchema,
  IsoDateTimeSchema,
  RepoIdSchema,
  RunIdSchema,
  TeamIdSchema,
} from '../ids';
import {
  WasteFindingSchema,
  WasteKindSchema,
  RepoContextPackSchema,
} from '../entities/efficiency';
import { ContextRuleSchema } from '../entities/after';

export const ListWasteFindingsQuerySchema = z.object({
  team: TeamIdSchema.optional(),
  agent: AgentIdSchema.optional(),
  model: z.string().optional(),
  repo: RepoIdSchema.optional(),
  kind: WasteKindSchema.optional(),
  run: RunIdSchema.optional(),
  since: IsoDateTimeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
});
export const ListWasteFindingsResponseSchema = z.object({
  findings: WasteFindingSchema.array(),
  totals: z.object({
    wastedTokens: z.number().nonnegative(),
    wastedUsd: z.number().nonnegative(),
    count: z.number().int().nonnegative(),
    byKind: z.record(
      WasteKindSchema,
      z.object({
        count: z.number().int().nonnegative(),
        wastedUsd: z.number().nonnegative(),
      }),
    ),
  }),
});
export const FindingParamsSchema = z.object({
  id: z.string().regex(/^waste_.+/),
});
export const CreateRuleFromFindingBodySchema = z
  .object({
    body: z.string().trim().min(1).max(4000).optional(),
    scopeGlobs: z.string().min(1).array().min(1).max(50).optional(),
  })
  .default({});
export const CreateRuleFromFindingResponseSchema = z.object({
  rule: ContextRuleSchema,
  created: z.boolean(),
});
export const RepoContextPackParamsSchema = z.object({ repoId: RepoIdSchema });
export const RepoContextPackQuerySchema = z.object({
  windowDays: z.coerce.number().int().min(1).max(365).optional(),
});
export const GetRepoContextPackResponseSchema = RepoContextPackSchema;
export type ListWasteFindingsQuery = z.infer<
  typeof ListWasteFindingsQuerySchema
>;
export type ListWasteFindingsResponse = z.infer<
  typeof ListWasteFindingsResponseSchema
>;
export type CreateRuleFromFindingBody = z.infer<
  typeof CreateRuleFromFindingBodySchema
>;
export type CreateRuleFromFindingResponse = z.infer<
  typeof CreateRuleFromFindingResponseSchema
>;
