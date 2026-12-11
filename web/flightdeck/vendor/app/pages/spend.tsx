import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  AGENT_VENDORS,
  ENDPOINTS,
  type BudgetStatus,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { parseCostPerChangeCsv } from '../api/spend';
import { MOCK_MODE, useData, useRefresh, useWorkspace } from '../workspace';
import {
  ActionButton,
  Badge,
  Empty,
  MetricHint,
  PageHeader,
  Panel,
  Progress,
  QueryState,
  download,
  money,
  humanize,
} from '../components/ui';
import './spend.css';

const hints = {
  forecast:
    'Linear month-to-date run-rate: spend divided by inclusive elapsed UTC calendar days, projected to month end.',
  burn: 'Actual spend as a percentage of the monthly limit. Warning starts at 80%; exceeded starts at 100%.',
  hardStop:
    'When enabled, actual monthly spend at 100% pauses runs in this scope. Extending a run budget does not bypass it.',
  cost: 'All spend in the selected month divided by distinct changes merged that month for the same team, agent and vendor. No merges means no denominator.',
  tolerance:
    'Vendor invoices are reconciled against recorded cost events. A difference within 2% of ledger spend is matched; over means invoiced above ledger spend.',
};
const tone = (level: string) =>
  level === 'ok' || level === 'matched'
    ? 'green'
    : level === 'exceeded' || level === 'over'
      ? 'red'
      : 'amber';
function Hint({ label, text }: { label: string; text: string }) {
  return (
    <span title={text}>
      <MetricHint label={label} text={text} />
    </span>
  );
}
export function SpendPage() {
  const { roles, org } = useWorkspace();
  if (MOCK_MODE && !org)
    return (
      <p role="status" aria-label="Loading data">
        Loading permissions…
      </p>
    );
  if (!roles.some((role) => ['finops', 'platform', 'em'].includes(role)))
    return <Navigate to="/outcomes" replace />;
  return (
    <SpendView
      canEdit={roles.some((role) => ['finops', 'platform'].includes(role))}
    />
  );
}
function BudgetEditor({
  status,
  label,
}: {
  status: BudgetStatus;
  label: string;
}) {
  const { headers } = useWorkspace();
  const refresh = useRefresh();
  const [limit, setLimit] = useState(String(status.budget.limitUsd));
  const [hardStop, setHardStop] = useState(status.budget.hardStop);
  const [editing, setEditing] = useState(false);
  if (!editing)
    return (
      <button onClick={() => setEditing(true)} aria-label={`Edit ${label}`}>
        Edit
      </button>
    );
  return (
    <div className="spend-budget-edit">
      <input
        aria-label={`${label} limit USD`}
        type="number"
        min="0.01"
        step="0.01"
        value={limit}
        onChange={(event) => setLimit(event.target.value)}
      />
      <label>
        <input
          type="checkbox"
          aria-label={`${label} hard stop`}
          checked={hardStop}
          onChange={(event) => setHardStop(event.target.checked)}
        />{' '}
        Hard stop
      </label>
      <ActionButton
        disabled={!Number.isFinite(Number(limit)) || Number(limit) <= 0}
        action={() =>
          refresh(() =>
            apiCall(ENDPOINTS.upsertBudget, {
              headers,
              body: {
                scope: status.budget.scope,
                month: status.budget.month,
                limitUsd: Number(limit),
                hardStop,
              },
            }),
          )
        }
      >
        Save {label}
      </ActionButton>
      <button onClick={() => setEditing(false)}>Cancel</button>
    </div>
  );
}
function SpendView({ canEdit }: { canEdit: boolean }) {
  const { org, headers } = useWorkspace();
  const refresh = useRefresh();
  const [selectedMonth, setMonth] = useState('');
  const [teamId, setTeamId] = useState('');
  const [vendor, setVendor] = useState('');
  const [csv, setCsv] = useState('');
  const [fileError, setFileError] = useState('');
  const budgets = useData('spend-budgets', (h) =>
    apiCall(ENDPOINTS.listBudgets, { headers: h }),
  );
  const month =
    selectedMonth ||
    budgets.data?.budgets[0]?.budget.month ||
    new Date().toISOString().slice(0, 7);
  const months = [
    ...new Set([
      month,
      ...(budgets.data?.budgets.map((row) => row.budget.month) ?? []),
    ]),
  ]
    .sort()
    .reverse();
  const query = {
    month,
    ...(teamId ? { teamId } : {}),
    ...(vendor
      ? { vendor: AGENT_VENDORS.find((value) => value === vendor) }
      : {}),
  };
  const costs = useData(
    'spend-costs',
    async (h) =>
      parseCostPerChangeCsv(
        await apiCall(ENDPOINTS.costPerChangeCsv, { headers: h, query }),
      ),
    JSON.stringify(query),
  );
  const alerts = useData(
    'spend-alerts',
    (h) =>
      apiCall(ENDPOINTS.listBudgetAlerts, { headers: h, query: { month } }),
    month,
  );
  const billing = useData(
    'spend-billing',
    (h) =>
      apiCall(ENDPOINTS.getReconciliation, { headers: h, query: { month } }),
    month,
  );
  const scopeName = (scope: BudgetStatus['budget']['scope']) =>
    scope.kind === 'team'
      ? `Team ${org?.teams.find((team) => team.id === scope.teamId)?.name ?? scope.teamId}`
      : `Vendor ${humanize(scope.vendor)}`;
  const monthBudgets =
    budgets.data?.budgets.filter((row) => row.budget.month === month) ?? [];
  return (
    <div className="spend-page stack">
      <PageHeader
        title="Spend"
        eyebrow="FINOPS · MONTHLY CONTROL"
        description="Know the burn. Forecast the landing. Keep every team and vendor within budget."
      >
        <label className="field">
          Budget month
          <select
            aria-label="Budget month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          >
            {months.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      </PageHeader>
      {!canEdit && (
        <p className="notice" role="note">
          Read-only: EMs can review spend. Budget edits and invoice imports
          require FinOps or Platform.
        </p>
      )}
      <Panel
        title="Monthly budgets"
        meta="Actual spend controls alerts; forecast is advisory."
      >
        <QueryState query={budgets}>
          {monthBudgets.length ? (
            <div className="table-scroll">
              <table aria-label="Monthly budgets">
                <thead>
                  <tr>
                    <th scope="col">Scope</th>
                    <th scope="col">Limit</th>
                    <th scope="col">Spent</th>
                    <th scope="col">
                      Forecast <Hint label="Forecast" text={hints.forecast} />
                    </th>
                    <th scope="col">
                      Burn <Hint label="Burn" text={hints.burn} />
                    </th>
                    <th scope="col">Forecast %</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      Hard stop <Hint label="Hard stop" text={hints.hardStop} />
                    </th>
                    {canEdit && <th scope="col">Edit budget</th>}
                  </tr>
                </thead>
                <tbody>
                  {monthBudgets.map((row) => (
                    <tr key={row.budget.id}>
                      <th scope="row">{scopeName(row.budget.scope)}</th>
                      <td>{money(row.budget.limitUsd)}</td>
                      <td>{money(row.spentUsd)}</td>
                      <td>{money(row.forecastUsd)}</td>
                      <td className="spend-burn">
                        {row.burnPct.toFixed(1)}%
                        <Progress
                          value={Math.min(100, row.burnPct)}
                          tone={tone(row.level)}
                          label={`${scopeName(row.budget.scope)} burn`}
                        />
                      </td>
                      <td>{row.forecastPct.toFixed(1)}%</td>
                      <td>
                        <Badge tone={tone(row.level)}>{row.level}</Badge>
                      </td>
                      <td>{row.budget.hardStop ? 'Enabled' : 'Off'}</td>
                      {canEdit && (
                        <td>
                          <BudgetEditor
                            key={`${row.budget.updatedAt}-${row.budget.limitUsd}-${row.budget.hardStop}`}
                            status={row}
                            label={scopeName(row.budget.scope)}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No budgets for this month"
              text="Monthly budgets will appear here when configured."
            />
          )}
        </QueryState>
      </Panel>
      <Panel title="Budget alerts">
        <QueryState query={alerts}>
          <div className="panel-body stack">
            {alerts.data?.alerts.length ? (
              alerts.data.alerts.map((alert) => (
                <div className="row between" key={alert.id}>
                  <span>
                    {scopeName(alert.scope)} · {alert.threshold}% threshold ·{' '}
                    {money(alert.spentUsd)} of {money(alert.limitUsd)}
                  </span>
                  <Badge tone={alert.threshold === 100 ? 'red' : 'amber'}>
                    {alert.threshold === 100 ? 'exceeded' : 'warning'}
                  </Badge>
                </div>
              ))
            ) : (
              <p className="muted">No threshold alerts this month.</p>
            )}
          </div>
        </QueryState>
      </Panel>
      <Panel
        title="Cost per merged change"
        meta={<Hint label="Cost per merged change" text={hints.cost} />}
      >
        <div className="panel-body spend-controls">
          <label>
            Cost team
            <select
              aria-label="Cost team"
              value={teamId}
              onChange={(event) => setTeamId(event.target.value)}
            >
              <option value="">All teams</option>
              {org?.teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cost vendor
            <select
              aria-label="Cost vendor"
              value={vendor}
              onChange={(event) => setVendor(event.target.value)}
            >
              <option value="">All vendors</option>
              {AGENT_VENDORS.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </select>
          </label>
          <ActionButton
            action={async () =>
              download(
                `cost-per-change-${month}.csv`,
                await apiCall(ENDPOINTS.costPerChangeCsv, { headers, query }),
                'text/csv;charset=utf-8',
              )
            }
            success="CSV downloaded"
          >
            Download CSV
          </ActionButton>
        </div>
        <QueryState query={costs}>
          {costs.data?.length ? (
            <div className="table-scroll">
              <table aria-label="Cost per merged change">
                <thead>
                  <tr>
                    {[
                      'Month',
                      'Team',
                      'Agent',
                      'Vendor',
                      'Merged changes',
                      'Cost',
                      'Cost / merged change',
                    ].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {costs.data.map((row) => (
                    <tr
                      key={`${row.month}-${row.teamId}-${row.agentId}-${row.vendor}`}
                    >
                      <td>{row.month}</td>
                      <td>
                        {org?.teams.find((team) => team.id === row.teamId)
                          ?.name ?? row.teamId}
                      </td>
                      <td>
                        {org?.agents.find((agent) => agent.id === row.agentId)
                          ?.name ?? row.agentId}
                      </td>
                      <td>{humanize(row.vendor)}</td>
                      <td>{row.mergedChanges}</td>
                      <td>{money(row.costUsd)}</td>
                      <td>
                        {row.mergedChanges
                          ? money(row.costPerChangeUsd)
                          : '— (no merges)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No attributed costs"
              text="Try another month, team or vendor."
            />
          )}
        </QueryState>
      </Panel>
      <Panel
        title="Billing reconciliation"
        meta={<Hint label="Reconciliation tolerance" text={hints.tolerance} />}
      >
        <p className="muted small spend-tolerance">
          Matched within 2% of recorded spend. Invoice minus ledger = delta.
        </p>
        <QueryState query={billing}>
          {billing.data?.rows.length ? (
            <div className="table-scroll">
              <table aria-label="Billing reconciliation">
                <thead>
                  <tr>
                    {[
                      'Vendor',
                      'Month',
                      'Invoiced',
                      'Ledger',
                      'Delta',
                      'Delta %',
                      'Status',
                    ].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {billing.data.rows.map((row) => (
                    <tr key={`${row.vendor}-${row.month}`}>
                      <th scope="row">{humanize(row.vendor)}</th>
                      <td>{row.month}</td>
                      <td>{money(row.invoicedUsd)}</td>
                      <td>{money(row.ledgerUsd)}</td>
                      <td>{money(row.deltaUsd)}</td>
                      <td>
                        {row.deltaPct === null
                          ? 'No ledger spend'
                          : `${row.deltaPct.toFixed(1)}%`}
                      </td>
                      <td>
                        <Badge tone={tone(row.status)}>{row.status}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No reconciliation rows"
              text="Import a vendor invoice to compare it with recorded spend."
            />
          )}
        </QueryState>
        {canEdit && (
          <div className="panel-body spend-import">
            <h3>Import vendor invoices</h3>
            <p className="muted small">
              CSV columns: vendor,month,amountUsd,invoiceId,description
              (optional). Imports append lines; do not reimport an invoice.
            </p>
            <label>
              Invoice CSV file
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file)
                    void file
                      .text()
                      .then((text) => {
                        setCsv(text);
                        setFileError('');
                      })
                      .catch(() =>
                        setFileError('Could not read the invoice file.'),
                      );
                }}
              />
            </label>
            <label>
              Invoice CSV
              <textarea
                value={csv}
                onChange={(event) => setCsv(event.target.value)}
                placeholder="vendor,month,amountUsd,invoiceId&#10;devin,2026-11,1200,INV-001"
              />
            </label>
            {fileError && <p role="alert">{fileError}</p>}
            <ActionButton
              disabled={!csv.trim()}
              action={() =>
                refresh(() =>
                  apiCall(ENDPOINTS.importBilling, { headers, body: { csv } }),
                )
              }
              success="Invoices imported; reconciliation updated"
            >
              Import invoices
            </ActionButton>
          </div>
        )}
      </Panel>
    </div>
  );
}
