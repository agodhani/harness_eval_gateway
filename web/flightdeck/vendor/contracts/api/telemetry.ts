import { z } from 'zod';
import { RunIdSchema } from '../ids';
import {
  TelemetrySpanSchema,
  RunTelemetrySummarySchema,
} from '../entities/telemetry';

export const TelemetryIngestRequestSchema = z.object({
  spans: TelemetrySpanSchema.array().min(1).max(500),
});
export const TelemetryIngestEnvelopeSchema = z.object({
  spans: z.unknown().array().min(1).max(500),
});
const OtlpAttributesSchema = z
  .object({ key: z.string(), value: z.unknown() })
  .array();
export const TelemetryOtlpRequestSchema = z
  .object({
    resourceSpans: z
      .object({
        resource: z
          .object({ attributes: OtlpAttributesSchema.optional() })
          .optional(),
        scopeSpans: z
          .object({ spans: z.unknown().array().max(500) })
          .array()
          .max(500),
      })
      .array()
      .max(500),
  })
  .refine(
    (request) =>
      request.resourceSpans.reduce(
        (total, resource) =>
          total +
          resource.scopeSpans.reduce(
            (sum, scope) => sum + scope.spans.length,
            0,
          ),
        0,
      ) <= 500,
    'At most 500 spans',
  );
export const TelemetryOtlpResponseSchema = z.object({
  partialSuccess: z.object({
    rejectedSpans: z.number().int().nonnegative(),
    errorMessage: z.string(),
  }),
});
export type TelemetryOtlpRequest = z.infer<typeof TelemetryOtlpRequestSchema>;
export const TelemetryIngestResponseSchema = z.object({
  accepted: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  rejected: z
    .object({ index: z.number().int().nonnegative(), reason: z.string() })
    .array(),
});
export const RunTraceResponseSchema = z.object({
  runId: RunIdSchema,
  spans: TelemetrySpanSchema.array(),
  summary: RunTelemetrySummarySchema,
});
export type TelemetryIngestRequest = z.infer<
  typeof TelemetryIngestRequestSchema
>;
export type TelemetryIngestResponse = z.infer<
  typeof TelemetryIngestResponseSchema
>;
export type RunTraceResponse = z.infer<typeof RunTraceResponseSchema>;
