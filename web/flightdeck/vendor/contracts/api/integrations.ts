import { z } from 'zod';
export const IntegrationStatusSchema = z.object({
  kind: z.enum(['scm', 'ci', 'tracker', 'webhook']),
  provider: z.string(),
  mode: z.enum(['live', 'simulated']),
  connected: z.boolean(),
  detail: z.string(),
  lastSyncAt: z.string().datetime().optional(),
  lastSyncOk: z.boolean().optional(),
  lastError: z.string().optional(),
});
export type IntegrationStatus = z.infer<typeof IntegrationStatusSchema>;
export const ListIntegrationsResponseSchema = z.object({
  items: IntegrationStatusSchema.array(),
});
export type ListIntegrationsResponse = z.infer<
  typeof ListIntegrationsResponseSchema
>;
export const SyncIntegrationParamsSchema = z.object({
  kind: z.enum(['scm', 'ci', 'tracker']),
});
export const SyncIntegrationResponseSchema = z.object({
  status: IntegrationStatusSchema,
  synced: z.number().int().nonnegative(),
});
export type SyncIntegrationResponse = z.infer<
  typeof SyncIntegrationResponseSchema
>;
export const GithubWebhookBodySchema = z.unknown();
export type GithubWebhookBody = z.infer<typeof GithubWebhookBodySchema>;
export const GithubWebhookResponseSchema = z.object({ ok: z.boolean() });
export type GithubWebhookResponse = z.infer<typeof GithubWebhookResponseSchema>;
