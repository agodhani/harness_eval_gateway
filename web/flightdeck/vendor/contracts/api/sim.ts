import { z } from 'zod';
import * as ids from '../ids';
import * as shared from '../common';
export const RunScenarioParamsSchema = z.object({
  name: shared.SimScenarioSchema,
});
export type RunScenarioParams = z.infer<typeof RunScenarioParamsSchema>;
export const RunScenarioResponseSchema = z.object({
  scenario: shared.SimScenarioSchema,
  startedAt: ids.IsoDateTimeSchema,
  runIds: ids.RunIdSchema.array(),
  complete: z.boolean().optional(),
});
export type RunScenarioResponse = z.infer<typeof RunScenarioResponseSchema>;
export const SIM_CLOCK_ACTIONS = ['pause', 'resume', 'step', 'speed'] as const;
export const SimClockActionSchema = z.enum(SIM_CLOCK_ACTIONS);
export type SimClockAction = z.infer<typeof SimClockActionSchema>;
export const SimClockBodySchema = z.object({
  action: SimClockActionSchema,
  speed: z.number().positive().optional(),
});
export type SimClockBody = z.infer<typeof SimClockBodySchema>;
export const SimClockResponseSchema = z.object({
  paused: z.boolean(),
  speed: z.number(),
  now: ids.IsoDateTimeSchema,
});
export type SimClockResponse = z.infer<typeof SimClockResponseSchema>;
export const ResetDemoResponseSchema = z.object({
  status: z.literal('resetting'),
  requestedAt: ids.IsoDateTimeSchema,
});
export type ResetDemoResponse = z.infer<typeof ResetDemoResponseSchema>;
