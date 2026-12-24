import { useEffect, useId, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ENDPOINTS,
  OPS_ENDPOINTS,
  type OpsSummary,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { MOCK_MODE, useData, useWorkspace } from '../workspace';
import { useEventStream } from '../hooks/use-event-stream';
import {
  ActionButton,
  Badge,
  Empty,
  PageHeader,
  Panel,
  Progress,
  QueryState,
  Stat,
  money,
  humanize,
} from '../components/ui';
import './ops.css';

const opsKinds = new Set([
  'error_spike',
  'latency_slo',
  'quota_exhaustion',
  'cost_anomaly',
  'compaction_storm',
]);
const number = (value: number) =>
  value.toLocaleString('en-US', { maximumFractionDigits: 1 });
const pct = (value: number) => number(value) + '%';
type Point = OpsSummary['series'][number];
function Chart({
  title,
  points,
  fields,
  unit,
}: {
  title: string;
  points: Point[];
  fields: ('requests' | 'errors' | 'p95Ms' | 'tokens' | 'compactions')[];
  unit: string;
}) {
  const id = useId();
  const max = Math.max(
    1,
    ...points.flatMap((point) => fields.map((field) => point[field])),
  );
  return (
    <Panel title={title} meta={unit}>
      {points.length ? (
        <>
          <svg
            className="ops-chart"
            viewBox="0 0 600 130"
            role="img"
            aria-labelledby={id}
          >
            <title id={id}>
              {title}: latest {points.length} minute buckets. Maximum{' '}
              {number(max)} {unit}.
            </title>
            {[20, 65, 110].map((y) => (
              <line
                key={y}
                x1="12"
                x2="588"
                y1={y}
                y2={y}
                className="ops-gridline"
              />
            ))}
            {fields.map((field, index) => (
              <polyline
                key={field}
                className={index ? 'ops-line-error' : 'ops-line'}
                fill="none"
                strokeWidth="2.5"
                points={points
                  .map(
                    (point, i) =>
                      12 +
                      (i * 576) / Math.max(1, points.length - 1) +
                      ',' +
                      (110 - (point[field] / max) * 95),
                  )
                  .join(' ')}
              />
            ))}
            {points.length === 1 &&
              fields.map((field, i) => (
                <circle
                  key={field}
                  cx="12"
                  cy={110 - (points[0]![field] / max) * 95}
                  r="3"
                  className={i ? 'ops-line-error' : 'ops-line'}
                />
              ))}
          </svg>
          <p className="ops-chart-caption muted small">
            {fields.map(humanize).join(' / ')} ·{' '}
            {new Date(points[0]!.at).toISOString().slice(11, 16)}–
            {new Date(points.at(-1)!.at).toISOString().slice(11, 16)} UTC · 0–
            {number(max)}
          </p>
          <div className="ops-sr-only">
            <table aria-label={title + ' data'}>
              <thead>
                <tr>
                  <th>Minute UTC</th>
                  {fields.map((field) => (
                    <th key={field}>{humanize(field)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {points.map((point) => (
                  <tr key={point.at}>
                    <th>{point.at}</th>
                    {fields.map((field) => (
                      <td key={field}>{point[field]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <Empty title="No telemetry in this window." />
      )}
    </Panel>
  );
}
export function OpsPage() {
  const { roles, org } = useWorkspace();
  const [windowMinutes, setWindow] = useState(60);
  if (MOCK_MODE && !org)
    return (
      <p role="status" aria-label="Loading data">
        Loading permissions…
      </p>
    );
  if (!roles.some((role) => ['devops', 'platform', 'em'].includes(role)))
    return <Navigate to="/tower" replace />;
  return (
    <OpsView
      key={windowMinutes}
      windowMinutes={windowMinutes}
      setWindow={setWindow}
      canEdit={roles.some((role) => ['devops', 'platform'].includes(role))}
    />
  );
}
function OpsView({
  windowMinutes,
  setWindow,
  canEdit,
}: {
  windowMinutes: number;
  setWindow(value: number): void;
  canEdit: boolean;
}) {
  const { headers, team } = useWorkspace();
  const client = useQueryClient();
  const summary = useData(
    'ops-summary',
    (headers) =>
      apiCall(OPS_ENDPOINTS.summary, { headers, query: { windowMinutes } }),
    windowMinutes,
  );
  const rules = useData('ops-rules', (headers) =>
    apiCall(OPS_ENDPOINTS.alertRules, { headers }),
  );
  const alerts = useData('ops-alerts', (headers) =>
    apiCall(ENDPOINTS.listAlerts, { headers, query: { limit: 200 } }),
  );
  const [points, setPoints] = useState<Point[]>([]);
  const [evaluation, setEvaluation] = useState('');
  useEffect(() => {
    if (summary.data) setPoints(summary.data.series.slice(-60));
  }, [summary.data]);
  const stream = useEventStream((event) => {
    if (event.type === 'ops.metrics') {
      const next = event.data.summary;
      if (next.windowMinutes === windowMinutes) {
        client.setQueryData(
          ['ops-summary', headers['X-Flightdeck-Persona'], team, windowMinutes],
          (old: OpsSummary | undefined) =>
            !old || next.generatedAt >= old.generatedAt ? next : old,
        );
      } else void summary.refetch({ cancelRefetch: false });
    }
    if (event.type === 'alert' && opsKinds.has(event.data.alert.kind)) {
      void alerts.refetch({ cancelRefetch: false });
      void rules.refetch({ cancelRefetch: false });
    }
  });
  const data = summary.data;
  const recent = alerts.data?.items
    .filter((alert) => opsKinds.has(alert.kind))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 10);
  return (
    <div className="ops-page">
      <PageHeader
        title="Ops"
        eyebrow="DEVOPS OBSERVABILITY"
        description="Gateway health, model usage and operational alerts — live from your telemetry."
      >
        <span role="status" aria-label="Stream connection">
          <Badge tone={stream.connected ? 'green' : 'amber'}>
            {stream.connected ? 'Live' : 'Reconnecting'}
          </Badge>
        </span>
        <label className="ops-window">
          Window
          <select
            aria-label="Ops window"
            value={windowMinutes}
            onChange={(event) => setWindow(Number(event.target.value))}
          >
            <option value={15}>15m</option>
            <option value={60}>1h</option>
            <option value={360}>6h</option>
            <option value={1440}>24h</option>
          </select>
        </label>
      </PageHeader>
      <QueryState query={summary}>
        {data && (
          <>
            <div className="ops-kpis">
              {[
                [
                  'Requests/min',
                  number(data.totals.requests / windowMinutes),
                  'Gateway requests divided by window minutes.',
                ],
                [
                  'Error rate',
                  pct(data.totals.errorRate * 100),
                  'Gateway server errors divided by requests in this window.',
                ],
                [
                  'p50 latency',
                  number(data.totals.p50Ms) + ' ms',
                  'Median sampled gateway request duration.',
                ],
                [
                  'p95 latency',
                  number(data.totals.p95Ms) + ' ms',
                  '95th percentile sampled gateway request duration.',
                ],
                [
                  'Tokens/min',
                  number(data.totals.tokensPerMin),
                  'Model input and output tokens divided by window minutes.',
                ],
                [
                  'Cache hit',
                  pct(data.totals.cacheHitPct),
                  'Cached model input tokens divided by input tokens.',
                ],
                [
                  'Compactions/hour',
                  number(data.totals.compactionsPerHour),
                  'Compaction count extrapolated to an hourly rate.',
                ],
                [
                  'Policy decision p95',
                  number(data.totals.policyDecisionP95Ms) + ' ms',
                  '95th percentile sampled policy decision duration.',
                ],
                [
                  'Cost in window',
                  money(data.totals.costUsd),
                  'Sum of recorded model call costs in this window.',
                ],
              ].map(([label, value, hint]) => (
                <Stat
                  key={label}
                  label={label!}
                  value={value}
                  hint={hint!}
                  detail={windowMinutes + ' minute window'}
                />
              ))}
            </div>
            <p className="muted small">
              Gateway HTTP charts show traffic observed since this server
              started, not historical model calls. Seeded model history appears
              in the token and compaction charts.
            </p>
            <div className="ops-charts">
              <Chart
                title="Gateway requests & errors"
                points={points}
                fields={['requests', 'errors']}
                unit="calls/min"
              />
              <Chart
                title="Gateway p95 latency"
                points={points}
                fields={['p95Ms']}
                unit="ms"
              />
              <Chart
                title="Tokens"
                points={points}
                fields={['tokens']}
                unit="tokens/min"
              />
              <Chart
                title="Compactions"
                points={points}
                fields={['compactions']}
                unit="events/min"
              />
            </div>
            <Panel
              title="By vendor/model"
              meta="Model calls in selected window"
            >
              <div className="table-scroll">
                <table aria-label="By vendor/model">
                  <thead>
                    <tr>
                      {[
                        'Vendor / model',
                        'Calls',
                        'Error rate',
                        'p50',
                        'p95',
                        'Tokens in',
                        'Out',
                        'Cached',
                        'Cache hit',
                        'Cost',
                      ].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.byVendorModel.map((model) => (
                      <tr key={model.vendor + '/' + model.model}>
                        <th scope="row">
                          {humanize(model.vendor)}
                          <span className="ops-subline muted">
                            {model.model}
                          </span>
                        </th>
                        <td>{number(model.calls)}</td>
                        <td>{pct(model.errorRate * 100)}</td>
                        <td>{number(model.p50Ms)} ms</td>
                        <td>{number(model.p95Ms)} ms</td>
                        <td>{number(model.tokensIn)}</td>
                        <td>{number(model.tokensOut)}</td>
                        <td>{number(model.tokensCached)}</td>
                        <td>{pct(model.cacheHitPct)}</td>
                        <td>{money(model.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!data.byVendorModel.length && (
                <Empty title="No model calls in this window." />
              )}
            </Panel>
            <div className="ops-charts">
              <Panel title="By tool">
                <div className="table-scroll">
                  <table aria-label="By tool">
                    <thead>
                      <tr>
                        <th>Tool</th>
                        <th>Calls</th>
                        <th>Error rate</th>
                        <th>p95</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byTool.map((tool) => (
                        <tr key={tool.name}>
                          <th scope="row">{tool.name}</th>
                          <td>{number(tool.calls)}</td>
                          <td>{pct(tool.errorRate * 100)}</td>
                          <td>{number(tool.p95Ms)} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!data.byTool.length && (
                  <Empty title="No tool calls in this window." />
                )}
              </Panel>
              <Panel title="Quota headroom" meta="Warning ≤25% · critical ≤10%">
                <div className="ops-quotas">
                  {data.quotas.map((quota) => (
                    <div key={quota.vendor + '/' + quota.keyId}>
                      <div className="ops-quota-label">
                        <strong>
                          {humanize(quota.vendor)} / {quota.keyId}
                        </strong>
                        <Badge
                          tone={
                            quota.headroomPct <= 10
                              ? 'red'
                              : quota.headroomPct <= 25
                                ? 'amber'
                                : 'green'
                          }
                        >
                          {pct(quota.headroomPct)} ·{' '}
                          {quota.headroomPct <= 10
                            ? 'critical'
                            : quota.headroomPct <= 25
                              ? 'warning'
                              : 'healthy'}
                        </Badge>
                      </div>
                      <Progress
                        label={
                          quota.vendor + ' ' + quota.keyId + ' quota headroom'
                        }
                        value={quota.headroomPct}
                        tone={
                          quota.headroomPct <= 10
                            ? 'red'
                            : quota.headroomPct <= 25
                              ? 'amber'
                              : 'green'
                        }
                      />
                    </div>
                  ))}
                  {!data.quotas.length && (
                    <Empty title="No rate-limit observations in this window." />
                  )}
                </div>
              </Panel>
            </div>
          </>
        )}
      </QueryState>
      <Panel
        title="Alert rules"
        meta={
          canEdit
            ? 'Manual evaluation uses the same rules as the background timer'
            : 'Read-only'
        }
      >
        <div className="ops-controls">
          {canEdit && (
            <ActionButton
              action={async () => {
                const result = await apiCall(OPS_ENDPOINTS.evaluateAlerts, {
                  headers,
                  body: {},
                });
                setEvaluation(
                  result.fire.length +
                    ' fired · ' +
                    result.resolve.length +
                    ' resolved',
                );
                await Promise.all([rules.refetch(), alerts.refetch()]);
              }}
            >
              Evaluate now
            </ActionButton>
          )}
          <span role="status">{evaluation}</span>
        </div>
        <QueryState query={rules}>
          <div className="table-scroll">
            <table aria-label="Alert rules">
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Severity</th>
                  <th>Hold / cooldown</th>
                  <th>Current state</th>
                </tr>
              </thead>
              <tbody>
                {rules.data &&
                  Object.values(rules.data.rules).map((rule) => {
                    const states = Object.values(rules.data.state).filter(
                      (state) => state.ruleId === rule.id,
                    );
                    return (
                      <tr key={rule.id}>
                        <th scope="row">
                          {humanize(rule.kind)}
                          <span className="ops-subline muted">{rule.id}</span>
                        </th>
                        <td>{rule.severity}</td>
                        <td>
                          {rule.forMs / 1000}s / {rule.cooldownMs / 1000}s
                        </td>
                        <td>
                          {!rule.enabled
                            ? 'Disabled'
                            : !states.length
                              ? 'Normal'
                              : states.map((state) => (
                                  <div key={state.dedupKey}>
                                    {state.active
                                      ? 'Firing'
                                      : state.pendingSince
                                        ? 'Pending'
                                        : 'Cooldown'}{' '}
                                    · {state.severity} ·{' '}
                                    {Object.values(state.labels).join(' / ') ||
                                      'All vendors'}{' '}
                                    · {number(state.value)} /{' '}
                                    {number(state.threshold)}
                                  </div>
                                ))}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </QueryState>
      </Panel>
      <div className="ops-charts">
        <Panel
          title="Recent ops alerts"
          meta={<Link to="/tower">Open Tower →</Link>}
        >
          <QueryState query={alerts}>
            {recent?.length ? (
              <ul className="ops-alerts">
                {recent.map((alert) => (
                  <li key={alert.id}>
                    <Link to="/tower">{alert.title}</Link>{' '}
                    <Badge
                      tone={
                        alert.resolvedAt
                          ? 'green'
                          : alert.severity === 'critical'
                            ? 'red'
                            : 'amber'
                      }
                    >
                      {alert.resolvedAt ? 'Resolved' : alert.severity}
                    </Badge>
                    <span className="ops-subline muted small">
                      {humanize(alert.kind)} ·{' '}
                      {new Date(alert.createdAt)
                        .toISOString()
                        .slice(0, 16)
                        .replace('T', ' ')}{' '}
                      UTC
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No operational alerts yet." />
            )}
          </QueryState>
        </Panel>
        <Panel title="Scrape & export">
          <div className="ops-export">
            <p>
              Prometheus scrape path: <code>/metrics</code>
            </p>
            <p>
              Scrapes require a configured bearer token or an authorized
              session.
            </p>
            <p>
              OTLP status is not exposed by the API. Export is opt-in and
              disabled unless configured.
            </p>
            <a href="https://github.com/agodhani/agent-gateway/blob/main/docs/observability.md">
              docs/observability.md — configuration reference
            </a>
          </div>
        </Panel>
      </div>
    </div>
  );
}
