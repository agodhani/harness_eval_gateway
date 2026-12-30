import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { ListQuerySchema, QueryBooleanSchema, paginated } from './common';
export const TicketParamsSchema = z.object({ id: ids.TicketIdSchema });
export type TicketParams = z.infer<typeof TicketParamsSchema>;
export const TicketWithReadinessSchema = z.object({
  ticket: e.TicketSchema,
  readiness: e.ReadinessSchema,
  estReviewMinutes: z.number().optional(),
});
export type TicketWithReadiness = z.infer<typeof TicketWithReadinessSchema>;
export const ListTicketsQuerySchema = ListQuerySchema.extend({
  ready: QueryBooleanSchema.optional(),
  team: ids.TeamIdSchema.optional(),
  eligibility: e.EligibilitySchema.optional(),
});
export type ListTicketsQuery = z.infer<typeof ListTicketsQuerySchema>;
export const ListTicketsResponseSchema = paginated(TicketWithReadinessSchema);
export type ListTicketsResponse = z.infer<typeof ListTicketsResponseSchema>;
export const PatchTicketBodySchema = e.TicketSchema.pick({
  title: true,
  body: true,
  acceptanceCriteria: true,
  labels: true,
  linkedPaths: true,
  estimate: true,
  priority: true,
}).partial();
export type PatchTicketBody = z.infer<typeof PatchTicketBodySchema>;
