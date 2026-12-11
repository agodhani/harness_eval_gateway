import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
export const GetCapacityQuerySchema = z.object({
  team: ids.TeamIdSchema.optional(),
});
export type GetCapacityQuery = z.infer<typeof GetCapacityQuerySchema>;
export const GetCapacityResponseSchema = z.object({
  teams: e.RunwaySchema.array(),
});
export type GetCapacityResponse = z.infer<typeof GetCapacityResponseSchema>;
