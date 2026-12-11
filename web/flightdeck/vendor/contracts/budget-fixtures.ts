const monthlyBudgetFixture = {
  id: 'budget-fixture',
  scope: { kind: 'vendor', vendor: 'devin' },
  month: '2025-01',
  limitUsd: 100,
  hardStop: false,
  updatedAt: '2025-01-06T12:00:00.000Z',
} as const;
export const BUDGET_API_FIXTURES = {
  listBudgets: {
    query: {},
    response: {
      budgets: [
        {
          budget: monthlyBudgetFixture,
          spentUsd: 10,
          forecastUsd: 310 / 6,
          burnPct: 10,
          forecastPct: 310 / 6,
          level: 'ok' as const,
          daysElapsed: 6,
          daysInMonth: 31,
        },
      ],
    },
  },
  upsertBudget: {
    body: {
      scope: monthlyBudgetFixture.scope,
      month: monthlyBudgetFixture.month,
      limitUsd: 100,
      hardStop: false,
    },
    response: monthlyBudgetFixture,
  },
  listBudgetAlerts: { query: {}, response: { alerts: [] } },
  costPerChangeCsv: {
    query: {},
    response:
      'month,teamId,agentId,vendor,mergedChanges,costUsd,costPerChangeUsd\r\n',
  },
  importBilling: {
    body: 'vendor,month,amountUsd,invoiceId\ndevin,2025-01,10,inv1',
    response: { rows: [] },
  },
  getReconciliation: { query: {}, response: { rows: [] } },
};
