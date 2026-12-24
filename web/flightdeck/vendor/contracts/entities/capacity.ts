import { z } from 'zod';
import * as ids from '../ids';
import { TicketPrioritySchema } from './work';
export const RunwayQueuedItemSchema = z.object({
  runId: ids.RunIdSchema,
  ticketId: ids.TicketIdSchema,
  priority: TicketPrioritySchema,
  position: z.number(),
  estMinutes: z.number(),
});
export type RunwayQueuedItem = z.infer<typeof RunwayQueuedItemSchema>;
export const RunwayReviewerSchema = z.object({
  personId: ids.PersonIdSchema,
  capacityMinutes: z.number(),
  assignedMinutes: z.number(),
  loadPct: z.number(),
});
export type RunwayReviewer = z.infer<typeof RunwayReviewerSchema>;
export const RunwaySchema = z.object({
  teamId: ids.TeamIdSchema,
  weekStart: ids.IsoDateTimeSchema,
  weeklyReviewMinutes: z.number(),
  maxUtilization: z.number().min(0).max(1),
  demandMinutes: z.number(),
  utilization: z.number(),
  queued: RunwayQueuedItemSchema.array(),
  reviewers: RunwayReviewerSchema.array(),
});
export type Runway = z.infer<typeof RunwaySchema>;
