import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { ListQuerySchema, paginated } from './common';
export const CONTEXT_EXPORT_FORMATS = [
  'agents_md',
  'claude_md',
  'cursor_rules',
] as const;
export const ContextExportFormatSchema = z.enum(CONTEXT_EXPORT_FORMATS);
export type ContextExportFormat = z.infer<typeof ContextExportFormatSchema>;
export const ContextRuleParamsSchema = z.object({
  id: ids.ContextRuleIdSchema,
});
export type ContextRuleParams = z.infer<typeof ContextRuleParamsSchema>;
export const ListContextRulesQuerySchema = ListQuerySchema.extend({
  status: e.ContextRuleStatusSchema.optional(),
  scope: z.string().optional(),
});
export type ListContextRulesQuery = z.infer<typeof ListContextRulesQuerySchema>;
export const ListContextRulesResponseSchema = paginated(e.ContextRuleSchema);
export type ListContextRulesResponse = z.infer<
  typeof ListContextRulesResponseSchema
>;
export const CreateContextRuleBodySchema = z.object({
  scopeGlobs: z.string().array(),
  body: z.string(),
  repoId: ids.RepoIdSchema.optional(),
});
export type CreateContextRuleBody = z.infer<typeof CreateContextRuleBodySchema>;
export const AcceptProposalBodySchema = CreateContextRuleBodySchema.pick({
  body: true,
  scopeGlobs: true,
}).partial();
export type AcceptProposalBody = z.infer<typeof AcceptProposalBodySchema>;
export const ExportContextQuerySchema = z.object({
  format: ContextExportFormatSchema,
  repo: ids.RepoIdSchema.optional(),
});
export type ExportContextQuery = z.infer<typeof ExportContextQuerySchema>;
export const ExportContextResponseSchema = z.object({
  format: ContextExportFormatSchema,
  filename: z.string(),
  content: z.string(),
  diff: z.string().optional(),
});
export type ExportContextResponse = z.infer<typeof ExportContextResponseSchema>;
