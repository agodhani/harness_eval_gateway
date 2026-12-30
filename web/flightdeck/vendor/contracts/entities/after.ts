import { z } from 'zod';
import * as ids from '../ids';
export const DEPLOY_ENVIRONMENTS = ['staging', 'prod'] as const;
export const DeployEnvironmentSchema = z.enum(DEPLOY_ENVIRONMENTS);
export type DeployEnvironment = z.infer<typeof DeployEnvironmentSchema>;
export const DEPLOY_STATUSES = ['succeeded', 'failed', 'rolled_back'] as const;
export const DeployStatusSchema = z.enum(DEPLOY_STATUSES);
export type DeployStatus = z.infer<typeof DeployStatusSchema>;
export const DeploySchema = z.object({
  id: ids.DeployIdSchema,
  changeSetIds: ids.ChangeSetIdSchema.array(),
  env: DeployEnvironmentSchema,
  at: ids.IsoDateTimeSchema,
  progressive: z.boolean(),
  status: DeployStatusSchema,
});
export type Deploy = z.infer<typeof DeploySchema>;
export const INCIDENT_SEVERITIES = ['sev1', 'sev2', 'sev3', 'sev4'] as const;
export const IncidentSeveritySchema = z.enum(INCIDENT_SEVERITIES);
export type IncidentSeverity = z.infer<typeof IncidentSeveritySchema>;
export const IncidentSchema = z.object({
  id: ids.IncidentIdSchema,
  deployId: ids.DeployIdSchema.optional(),
  severity: IncidentSeveritySchema,
  title: z.string(),
  openedAt: ids.IsoDateTimeSchema,
  resolvedAt: ids.IsoDateTimeSchema.optional(),
  linkedRunIds: ids.RunIdSchema.array(),
});
export type Incident = z.infer<typeof IncidentSchema>;
export const CONTEXT_RULE_STATUSES = ['active', 'proposed', 'retired'] as const;
export const ContextRuleStatusSchema = z.enum(CONTEXT_RULE_STATUSES);
export type ContextRuleStatus = z.infer<typeof ContextRuleStatusSchema>;
export const CONTEXT_RULE_ORIGINS = [
  'manual',
  'review_pattern',
  'incident',
] as const;
export const ContextRuleOriginSchema = z.enum(CONTEXT_RULE_ORIGINS);
export type ContextRuleOrigin = z.infer<typeof ContextRuleOriginSchema>;
export const ContextRuleSchema = z.object({
  id: ids.ContextRuleIdSchema,
  scopeGlobs: z.string().array(),
  body: z.string(),
  ownerId: ids.PersonIdSchema,
  status: ContextRuleStatusSchema,
  origin: ContextRuleOriginSchema,
  evidenceRefs: z.string().array(),
  lastReviewedAt: ids.IsoDateTimeSchema.nullable(),
  version: z.number(),
  repoId: ids.RepoIdSchema.optional(),
  usageCount: z.number(),
  createdAt: ids.IsoDateTimeSchema,
});
export type ContextRule = z.infer<typeof ContextRuleSchema>;
