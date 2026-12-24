import { z } from 'zod';
import { IsoDateTimeSchema } from './ids';
import { AgentVendorSchema } from './entities/agents';
import { defineEndpoint } from './api/common';

const count = z.number().int().nonnegative();
const amount = z.number().finite().nonnegative();
const percent = amount.max(100);
const rate = amount.max(1);
export const OpsSummaryQuerySchema = z.object({
  windowMinutes: z.coerce.number().int().min(1).max(1440).default(60),
});
export const OpsTotalsSchema = z.object({
  requests: count,
  errors: count,
  errorRate: rate,
  p50Ms: amount,
  p95Ms: amount,
  tokensPerMin: amount,
  cacheHitPct: percent,
  compactionsPerHour: amount,
  policyDecisionP95Ms: amount,
  costUsd: amount,
});
export const OpsVendorModelSchema = z.object({
  vendor: AgentVendorSchema,
  model: z.string().min(1),
  calls: count,
  errorRate: rate,
  p50Ms: amount,
  p95Ms: amount,
  tokensIn: count,
  tokensOut: count,
  tokensCached: count,
  cacheHitPct: percent,
  costUsd: amount,
});
export const OpsToolSchema = z.object({
  name: z.string().min(1),
  calls: count,
  errorRate: rate,
  p95Ms: amount,
});
export const OpsQuotaSchema = z.object({
  vendor: AgentVendorSchema,
  keyId: z.string().min(1),
  remainingRequests: count.optional(),
  remainingTokens: count.optional(),
  limitRequests: count.optional(),
  limitTokens: count.optional(),
  headroomPct: percent,
  resetMs: amount.optional(),
});
export const OpsSeriesPointSchema = z.object({
  at: IsoDateTimeSchema,
  requests: count,
  errors: count,
  p95Ms: amount,
  tokens: count,
  compactions: count,
});
export const OpsSummarySchema = z.object({
  generatedAt: IsoDateTimeSchema,
  windowMinutes: z.number().int().min(1).max(1440),
  totals: OpsTotalsSchema,
  byVendorModel: OpsVendorModelSchema.array(),
  byTool: OpsToolSchema.array(),
  quotas: OpsQuotaSchema.array(),
  series: OpsSeriesPointSchema.array(),
});
export type OpsSummary = z.infer<typeof OpsSummarySchema>;
export type OpsSummaryQuery = z.infer<typeof OpsSummaryQuerySchema>;
export const OpsAlertKindSchema = z.enum([
  'error_spike',
  'latency_slo',
  'quota_exhaustion',
  'cost_anomaly',
  'compaction_storm',
]);
const alertSeverity = z.enum(['warn', 'critical']);
const duration = z.number().int().min(0).max(86_400_000);
const ruleCommon = {
  enabled: z.boolean().default(true),
  forMs: duration.default(0),
  resolveForMs: duration.default(30_000),
  cooldownMs: duration.default(300_000),
  hysteresis: z.number().gt(0).lt(1).default(0.8),
};
export const OpsAlertRulesSchema = z
  .object({
    error_spike: z
      .object({
        ...ruleCommon,
        id: z.string().min(1).default('error_spike'),
        kind: z.literal('error_spike').default('error_spike'),
        severity: alertSeverity.default('critical'),
        threshold: z.number().min(0).max(1).default(0.1),
        minCalls: count.positive().default(10),
        baselineMultiplier: z.number().finite().min(1).default(3),
      })
      .strict()
      .default({}),
    latency_slo: z
      .object({
        ...ruleCommon,
        id: z.string().min(1).default('latency_slo'),
        kind: z.literal('latency_slo').default('latency_slo'),
        severity: alertSeverity.default('warn'),
        modelMs: amount.positive().default(8000),
        gatewayMs: amount.positive().default(1500),
      })
      .strict()
      .default({}),
    quota_exhaustion: z
      .object({
        ...ruleCommon,
        id: z.string().min(1).default('quota_exhaustion'),
        kind: z.literal('quota_exhaustion').default('quota_exhaustion'),
        severity: alertSeverity.default('warn'),
        warnPct: percent.default(25),
        criticalPct: percent.default(10),
      })
      .strict()
      .default({}),
    cost_anomaly: z
      .object({
        ...ruleCommon,
        id: z.string().min(1).default('cost_anomaly'),
        kind: z.literal('cost_anomaly').default('cost_anomaly'),
        severity: alertSeverity.default('warn'),
        floorUsd: amount.positive().default(25),
        baselineMultiplier: z.number().finite().min(1).default(3),
      })
      .strict()
      .default({}),
    compaction_storm: z
      .object({
        ...ruleCommon,
        id: z.string().min(1).default('compaction_storm'),
        kind: z.literal('compaction_storm').default('compaction_storm'),
        severity: alertSeverity.default('warn'),
        perHour: amount.positive().default(30),
        perRun15m: count.positive().default(6),
      })
      .strict()
      .default({}),
  })
  .strict()
  .superRefine((rules, ctx) => {
    if (new Set(Object.values(rules).map((rule) => rule.id)).size !== 5)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Rule IDs must be unique',
      });
    if (rules.quota_exhaustion.criticalPct > rules.quota_exhaustion.warnPct)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Critical quota threshold must not exceed warning',
      });
  });
export type OpsAlertRules = z.infer<typeof OpsAlertRulesSchema>;
export const OpsAlertSignalSchema = z.object({
  ruleId: z.string().min(1),
  kind: OpsAlertKindSchema,
  severity: alertSeverity,
  labels: z.record(z.string()),
  dedupKey: z.string().min(1),
  value: amount,
  threshold: amount,
});
export type OpsAlertSignal = z.infer<typeof OpsAlertSignalSchema>;
export const OpsAlertStateEntrySchema = OpsAlertSignalSchema.extend({
  active: z.boolean(),
  pendingSince: IsoDateTimeSchema.optional(),
  healthySince: IsoDateTimeSchema.optional(),
  lastFiredAt: IsoDateTimeSchema.optional(),
  cooldownUntil: IsoDateTimeSchema.optional(),
});
export const OpsAlertStateSchema = z.record(OpsAlertStateEntrySchema);
export type OpsAlertState = z.infer<typeof OpsAlertStateSchema>;
export const OpsAlertEvaluationSchema = z.object({
  evaluatedAt: IsoDateTimeSchema,
  fire: OpsAlertSignalSchema.array(),
  resolve: OpsAlertSignalSchema.array(),
});
export const OpsAlertRulesResponseSchema = z.object({
  rules: OpsAlertRulesSchema,
  state: OpsAlertStateSchema,
});
export const OPS_ENDPOINTS = {
  summary: defineEndpoint({
    id: 'opsSummary',
    method: 'GET',
    path: '/ops/summary',
    summary: 'Gateway operational summary',
    owner: 'WS1',
    query: OpsSummaryQuerySchema,
    response: OpsSummarySchema,
  }),
  alertRules: defineEndpoint({
    id: 'opsAlertRules',
    method: 'GET',
    path: '/ops/alerts/rules',
    summary: 'Ops alert rules and current evaluator state',
    owner: 'WS1',
    response: OpsAlertRulesResponseSchema,
  }),
  evaluateAlerts: defineEndpoint({
    id: 'evaluateOpsAlerts',
    method: 'POST',
    path: '/ops/alerts/evaluate',
    summary: 'Evaluate operational alert rules',
    owner: 'WS1',
    body: z.object({}).strict().default({}),
    response: OpsAlertEvaluationSchema,
  }),
};
export function emptyOpsSummary(
  generatedAt: string,
  windowMinutes = 60,
): OpsSummary {
  return {
    generatedAt,
    windowMinutes,
    totals: {
      requests: 0,
      errors: 0,
      errorRate: 0,
      p50Ms: 0,
      p95Ms: 0,
      tokensPerMin: 0,
      cacheHitPct: 0,
      compactionsPerHour: 0,
      policyDecisionP95Ms: 0,
      costUsd: 0,
    },
    byVendorModel: [],
    byTool: [],
    quotas: [],
    series: [],
  };
}
