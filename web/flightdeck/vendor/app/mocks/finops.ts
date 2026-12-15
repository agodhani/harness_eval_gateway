import { http, HttpResponse } from 'msw';
import {
  API_PREFIX,
  MonthlyBudgetSchema,
  type BudgetStatus,
  type ReconciliationRow,
} from '@flightdeck/contracts';
import { teams, agents, AT } from './fixtures';
import { COST_CSV_HEADER } from '../api/spend';

const month = AT.slice(0, 7);
const budgets: BudgetStatus[] = teams.map((team, index) => ({
  budget: {
    id: `mock-budget-${team.id}`,
    scope: { kind: 'team', teamId: team.id },
    month,
    limitUsd: 1000,
    hardStop: false,
    updatedAt: AT,
  },
  spentUsd: index === 0 ? 850 : 550,
  forecastUsd: index === 0 ? 3187.5 : 2062.5,
  burnPct: index === 0 ? 85 : 55,
  forecastPct: index === 0 ? 318.75 : 206.25,
  level: index === 0 ? 'warning' : 'ok',
  daysElapsed: 8,
  daysInMonth: 30,
}));
const rows: ReconciliationRow[] = [
  {
    vendor: 'devin',
    month,
    invoicedUsd: 950,
    ledgerUsd: 850,
    deltaUsd: 100,
    deltaPct: (100 / 850) * 100,
    status: 'over',
  },
  {
    vendor: 'codex',
    month,
    invoicedUsd: 550,
    ledgerUsd: 550,
    deltaUsd: 0,
    deltaPct: 0,
    status: 'matched',
  },
];
export const finopsHandlers = [
  http.get(`${API_PREFIX}/budgets`, () => HttpResponse.json({ budgets })),
  http.put(`${API_PREFIX}/budgets`, async ({ request }) => {
    const input = (await request.json()) as Record<string, unknown>;
    const candidate = MonthlyBudgetSchema.parse({
      ...input,
      id: 'mock-new-budget',
      updatedAt: AT,
    });
    const existing = budgets.find(
      (row) =>
        JSON.stringify(row.budget.scope) === JSON.stringify(candidate.scope) &&
        row.budget.month === candidate.month,
    );
    if (!existing) return HttpResponse.json(candidate);
    existing.budget = { ...candidate, id: existing.budget.id };
    existing.burnPct = (existing.spentUsd / candidate.limitUsd) * 100;
    existing.forecastPct = (existing.forecastUsd / candidate.limitUsd) * 100;
    existing.level =
      existing.burnPct >= 100
        ? 'exceeded'
        : existing.burnPct >= 80
          ? 'warning'
          : 'ok';
    return HttpResponse.json(existing.budget);
  }),
  http.get(`${API_PREFIX}/budgets/alerts`, ({ request }) =>
    HttpResponse.json({
      alerts:
        new URL(request.url).searchParams.get('month') === month
          ? [
              {
                id: 'mock-budget-alert',
                budgetId: budgets[0]!.budget.id,
                threshold: 80,
                at: AT,
                spentUsd: 850,
                limitUsd: 1000,
                scope: budgets[0]!.budget.scope,
              },
            ]
          : [],
    }),
  ),
  http.get(`${API_PREFIX}/costs/per-change.csv`, ({ request }) => {
    const query = new URL(request.url).searchParams;
    const values = teams.flatMap((team, index) => {
      const agent = agents[index]!;
      return (!query.get('month') || query.get('month') === month) &&
        (!query.get('teamId') || query.get('teamId') === team.id) &&
        (!query.get('vendor') || query.get('vendor') === agent.vendor)
        ? [
            `${month},${team.id},${agent.id},${agent.vendor},5,${index === 0 ? 850 : 550},${index === 0 ? 170 : 110}`,
          ]
        : [];
    });
    return new HttpResponse([COST_CSV_HEADER, ...values, ''].join('\r\n'), {
      headers: { 'Content-Type': 'text/csv' },
    });
  }),
  http.get(`${API_PREFIX}/billing/reconciliation`, ({ request }) =>
    HttpResponse.json({
      rows: rows.filter(
        (row) =>
          !new URL(request.url).searchParams.get('month') ||
          row.month === new URL(request.url).searchParams.get('month'),
      ),
    }),
  ),
  http.post(`${API_PREFIX}/billing/import`, async ({ request }) => {
    const body = (await request.json()) as string | { csv: string };
    const csv = typeof body === 'string' ? body : body.csv;
    if (!csv.startsWith('vendor,month,amountUsd,invoiceId'))
      return HttpResponse.json(
        {
          error: {
            code: 'bad_request',
            message: 'Line 1: Invalid invoice header',
          },
        },
        { status: 400 },
      );
    return HttpResponse.json({ rows });
  }),
];
