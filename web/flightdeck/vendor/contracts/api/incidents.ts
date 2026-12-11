import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { ListQuerySchema, paginated } from './common';
export const ListIncidentsQuerySchema = ListQuerySchema.extend({
  team: ids.TeamIdSchema.optional(),
});
export type ListIncidentsQuery = z.infer<typeof ListIncidentsQuerySchema>;
export const IncidentParamsSchema = z.object({ id: ids.IncidentIdSchema });
export type IncidentParams = z.infer<typeof IncidentParamsSchema>;
export const ListIncidentsResponseSchema = paginated(e.IncidentSchema);
export type ListIncidentsResponse = z.infer<typeof ListIncidentsResponseSchema>;
export const BlastRadiusSchema = z.object({
  incident: e.IncidentSchema,
  deploys: e.DeploySchema.array(),
  changeSets: e.ChangeSetSchema.array(),
  runs: z
    .object({
      runId: ids.RunIdSchema,
      agentId: ids.AgentIdSchema,
      model: z.string(),
      policyVersion: z.number(),
      approvers: ids.PersonIdSchema.array(),
      dispatcherId: ids.PersonIdSchema,
    })
    .array(),
  related: z
    .object({
      deployId: ids.DeployIdSchema,
      changeSetIds: ids.ChangeSetIdSchema.array(),
      reason: z.string(),
    })
    .array(),
});
export type BlastRadius = z.infer<typeof BlastRadiusSchema>;
