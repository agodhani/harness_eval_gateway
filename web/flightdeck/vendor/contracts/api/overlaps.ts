import { z } from 'zod';
import * as e from '../entities/index';
import * as ids from '../ids';
import { ListQuerySchema, QueryBooleanSchema, paginated } from './common';
export const OverlapParamsSchema = z.object({ id: ids.OverlapIdSchema });
export type OverlapParams = z.infer<typeof OverlapParamsSchema>;
export const ListOverlapsQuerySchema = ListQuerySchema.extend({
  active: QueryBooleanSchema.optional(),
});
export type ListOverlapsQuery = z.infer<typeof ListOverlapsQuerySchema>;
export const ListOverlapsResponseSchema = paginated(e.OverlapSchema);
export type ListOverlapsResponse = z.infer<typeof ListOverlapsResponseSchema>;
export const ResolveOverlapBodySchema = z.object({
  resolution: e.OverlapResolutionSchema,
});
export type ResolveOverlapBody = z.infer<typeof ResolveOverlapBodySchema>;
