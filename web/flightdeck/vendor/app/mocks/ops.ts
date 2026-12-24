import { http, HttpResponse } from 'msw';
import {
  API_PREFIX,
  OpsAlertRulesSchema,
  OpsSummaryQuerySchema,
  emptyOpsSummary,
  type OpsSummary,
  type OpsAlertState,
} from '@flightdeck/contracts';
import { AT, id } from './fixtures';
import { store, publish } from './store';

export function opsSummary(windowMinutes = 60, tick = 0): OpsSummary {
  const generatedAt = new Date(Date.parse(AT) + tick * 5000).toISOString();
  const summary = emptyOpsSummary(generatedAt, windowMinutes);
  summary.totals = {
    requests: windowMinutes * 120 + tick,
    errors: Math.round(windowMinutes * 1.2),
    errorRate: 0.01,
    p50Ms: 140,
    p95Ms: 380 + tick,
    tokensPerMin: 2500,
    cacheHitPct: 35,
    compactionsPerHour: 48,
    policyDecisionP95Ms: 12,
    costUsd: windowMinutes * 0.75,
  };
  summary.byVendorModel = (['devin', 'claude_code', 'codex'] as const).map(
    (vendor, i) => ({
      vendor,
      model: ['demo-reasoner', 'demo-sonnet', 'demo-coder'][i]!,
      calls: windowMinutes * 2,
      errorRate: i === 0 ? 0.02 : 0,
      p50Ms: 400,
      p95Ms: 850 + i * 100,
      tokensIn: 5000,
      tokensOut: 1000,
      tokensCached: 1750,
      cacheHitPct: 35,
      costUsd: windowMinutes * 0.25,
    }),
  );
  summary.byTool = [
    { name: 'read_file', calls: 80, errorRate: 0, p95Ms: 20 },
    { name: 'run_tests', calls: 24, errorRate: 0.04, p95Ms: 120 },
  ];
  summary.quotas = [
    {
      vendor: 'devin',
      keyId: 'demo',
      remainingRequests: 5,
      limitRequests: 100,
      headroomPct: 5,
    },
    { vendor: 'codex', keyId: 'default', headroomPct: 72 },
  ];
  summary.series = Array.from(
    { length: Math.min(60, windowMinutes) },
    (_, i) => ({
      at: new Date(
        Date.parse(generatedAt) -
          (Math.min(60, windowMinutes) - 1 - i) * 60_000,
      ).toISOString(),
      requests: 110 + (i % 15) + tick,
      errors: i % 7 === 0 ? 3 : 1,
      p95Ms: 300 + (i % 6) * 20,
      tokens: 2400 + (i % 8) * 100,
      compactions: i > Math.min(60, windowMinutes) - 5 ? 1 : 0,
    }),
  );
  return summary;
}
const rules = OpsAlertRulesSchema.parse({});
const state: OpsAlertState = {};
const alert = {
  id: id('alert', 90),
  kind: 'quota_exhaustion' as const,
  severity: 'critical' as const,
  title: 'Ops quota_exhaustion',
  createdAt: AT,
  subjectRef: { type: 'system' as const, id: 'ops-mock-quota' },
};
store.alerts.push(alert);
export const opsHandlers = [
  http.get(API_PREFIX + '/ops/summary', ({ request }) => {
    const query = OpsSummaryQuerySchema.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return query.success
      ? HttpResponse.json(opsSummary(query.data.windowMinutes))
      : HttpResponse.json(
          { error: { code: 'validation', message: 'Invalid Ops window' } },
          { status: 400 },
        );
  }),
  http.get(API_PREFIX + '/ops/alerts/rules', () =>
    HttpResponse.json({ rules, state }),
  ),
  http.post(API_PREFIX + '/ops/alerts/evaluate', () => {
    const fire = state['ops-mock-quota']?.active
      ? []
      : [
          {
            ruleId: 'quota_exhaustion',
            kind: 'quota_exhaustion' as const,
            severity: 'critical' as const,
            labels: { vendor: 'devin', key: 'demo' },
            dedupKey: 'ops-mock-quota',
            value: 5,
            threshold: 10,
          },
        ];
    if (fire[0]) {
      state['ops-mock-quota'] = { ...fire[0], active: true, lastFiredAt: AT };
      if (!store.alerts.some((item) => item.id === alert.id))
        store.alerts.push(alert);
      publish({
        id: 'ops-alert-evaluated',
        at: AT,
        type: 'alert',
        data: { alert },
      });
    }
    return HttpResponse.json({ evaluatedAt: AT, fire, resolve: [] });
  }),
];
