import { z } from 'zod';
import { IsoDateTimeSchema, ChangeSetIdSchema, RunIdSchema } from './ids';
import { RiskTierSchema } from './common';
import { OpsSummarySchema } from './ops';
import {
  RunSchema,
  ApprovalSchema,
  LaneSchema,
  AlertSchema,
  RunwaySchema,
  LedgerSubjectSchema,
} from './entities/index';

export const SSE_PATH = '/flightdeck-api/api/v1/stream';
export const SSE_EVENT_TYPES = [
  'run.updated',
  'approval.created',
  'approval.decided',
  'lane.changed',
  'alert',
  'capacity.updated',
  'ledger.appended',
  'heartbeat',
  'ops.metrics',
] as const;
export const SseEventTypeSchema = z.enum(SSE_EVENT_TYPES);
export type SseEventType = z.infer<typeof SseEventTypeSchema>;
const envelope = z.object({
  id: z
    .string()
    .refine(
      (value) => !['\r', '\n', '\0'].some((char) => value.includes(char)),
      'Invalid SSE ID',
    ),
  at: IsoDateTimeSchema,
});
export const SseEventSchema = z.discriminatedUnion('type', [
  envelope.extend({
    type: z.literal('ops.metrics'),
    data: z.object({ summary: OpsSummarySchema }),
  }),
  envelope.extend({
    type: z.literal('run.updated'),
    data: z.object({ run: RunSchema }),
  }),
  envelope.extend({
    type: z.literal('approval.created'),
    data: z.object({ approval: ApprovalSchema }),
  }),
  envelope.extend({
    type: z.literal('approval.decided'),
    data: z.object({ approval: ApprovalSchema }),
  }),
  envelope.extend({
    type: z.literal('lane.changed'),
    data: z.object({
      changeSetId: ChangeSetIdSchema,
      runId: RunIdSchema.optional(),
      lane: LaneSchema,
      tier: RiskTierSchema,
    }),
  }),
  envelope.extend({
    type: z.literal('alert'),
    data: z.object({ alert: AlertSchema }),
  }),
  envelope.extend({
    type: z.literal('capacity.updated'),
    data: z.object({ runway: RunwaySchema }),
  }),
  envelope.extend({
    type: z.literal('ledger.appended'),
    data: z.object({
      seq: z.number().int().nonnegative(),
      type: z.string(),
      subject: LedgerSubjectSchema,
    }),
  }),
  envelope.extend({
    type: z.literal('heartbeat'),
    data: z.object({}).strict(),
  }),
]);
export type SseEvent = z.infer<typeof SseEventSchema>;
export function encodeSseEvent(evt: SseEvent): string {
  const event = SseEventSchema.parse(evt);
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}
