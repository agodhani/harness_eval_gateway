import { z } from 'zod';
import * as e from '../entities/index';
import { ListQuerySchema, QueryBooleanSchema, paginated } from './common';
export const GetOrgResponseSchema = z.object({
  org: e.OrgSchema,
  teams: e.TeamSchema.array(),
  people: e.PersonSchema.array(),
  repos: e.RepoSchema.array(),
  serviceAreas: e.ServiceAreaSchema.array(),
  agents: e.AgentSchema.array(),
});
export type GetOrgResponse = z.infer<typeof GetOrgResponseSchema>;
export const ListAlertsQuerySchema = ListQuerySchema.extend({
  open: QueryBooleanSchema.optional(),
});
export type ListAlertsQuery = z.infer<typeof ListAlertsQuerySchema>;
export const ListAlertsResponseSchema = paginated(e.AlertSchema);
export type ListAlertsResponse = z.infer<typeof ListAlertsResponseSchema>;
export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  sim: z.boolean(),
  db: z.enum(['ok', 'error']),
  floodReady: z.boolean().optional(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
