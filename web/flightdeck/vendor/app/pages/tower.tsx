import { Link } from 'react-router-dom';
import { ENDPOINTS, type AlertKind } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useNames } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Stat,
  Icon,
  pct,
  num,
  money,
  MetricHint,
} from '../components/ui';

const ALERT_COPY: Record<
  AlertKind,
  { detail: string; label: string; tone: string }
> = {
  error_spike: {
    detail: 'Gateway error rate exceeds its threshold.',
    label: 'Errors',
    tone: 'amber',
  },
  latency_slo: {
    detail: 'Gateway latency exceeds its objective.',
    label: 'Latency',
    tone: 'amber',
  },
  quota_exhaustion: {
    detail: 'Vendor quota headroom is low.',
    label: 'Quota',
    tone: 'amber',
  },
  cost_anomaly: {
    detail: 'Spend exceeds its expected baseline.',
    label: 'Cost',
    tone: 'amber',
  },
  compaction_storm: {
    detail: 'Context compactions exceed their threshold.',
    label: 'Compaction',
    tone: 'amber',
  },
  budget: {
    detail: 'Review monthly burn, forecasts and budget controls.',
    label: 'Budget',
    tone: 'amber',
  },
  taint_hold: {
    detail:
      'Outbound request to paste.example held after untrusted input. Security approval required.',
    label: 'Security',
    tone: 'red',
  },
  overlap: {
    detail: 'Overlapping claims need coordination before the next write.',
    label: 'Overlap',
    tone: 'amber',
  },
  breaker: {
    detail:
      'The run is paused. Review progress before resuming or re-dispatching.',
    label: 'Breaker',
    tone: 'amber',
  },
  gate_bounce: {
    detail:
      'The evidence gate returned this change to the agent before human review.',
    label: 'Evidence',
    tone: 'amber',
  },
  reviewer_overload: {
    detail: 'Reviewer capacity is full. Dispatch waits for review runway.',
    label: 'Capacity',
    tone: 'amber',
  },
  incident: {
    detail: 'Trace the incident to the change, run, policy and approver.',
    label: 'Incident',
    tone: 'red',
  },
  rule_proposed: {
    detail: 'Review feedback proposed a shared context rule for every agent.',
    label: 'Learning',
    tone: 'purple',
  },
};

export function TowerPage() {
  const { team, org } = useWorkspace();
  const teamName =
    org?.teams.find((item) => item.id === team)?.name ?? 'All teams';
  const names = useNames();
  const arrivals = useData('arrivals', (h) =>
    apiCall(ENDPOINTS.getArrivals, { headers: h, query: team ? { team } : {} }),
  );
  const capacity = useData('capacity', (h) =>
    apiCall(ENDPOINTS.getCapacity, { headers: h, query: team ? { team } : {} }),
  );
  const runs = useData('runs', (h) =>
    apiCall(ENDPOINTS.listRuns, {
      headers: h,
      query: {
        ...(team ? { team } : {}),
        state: [
          'executing',
          'paused',
          'awaiting_plan_approval',
          'landing',
          'in_review',
          'auto_merge_pending',
        ],
        limit: 200,
      },
    }),
  );
  const alerts = useData('alerts', (h) =>
    apiCall(ENDPOINTS.listAlerts, { headers: h }),
  );
  const runway = capacity.data?.teams[0];
  const outcomes = useData('outcomes', (h) =>
    apiCall(ENDPOINTS.getOutcomes, {
      headers: h,
      query: { segment: 'author_type' },
    }),
  );
  const merged =
    outcomes.data?.scorecards.reduce((n, c) => n + c.merged, 0) ?? 0;
  const approvals = useData('approvals', (h) =>
    apiCall(ENDPOINTS.listApprovals, {
      headers: h,
      query: { status: 'pending' },
    }),
  );
  const held = approvals.data?.items.find(
    ({ approval, run }) =>
      approval.scope === 'action' &&
      run.state !== 'abandoned' &&
      run.taint.level === 'untrusted_read',
  )?.run;
  const paused = runs.data?.items.find((r) => r.state === 'paused');
  return (
    <>
      <PageHeader
        title="Tower"
        eyebrow="YOUR ENGINEERING CONTROL PLANE"
        description="A clear view of what’s flying, what’s landing, and what needs you."
      >
        <Badge tone="green">
          <span className="live-dot" />
          Systems operational
        </Badge>
        <Link className="button primary" to="/preflight">
          Dispatch a run <Icon name="arrow" size={14} />
        </Link>
      </PageHeader>
      <QueryState query={capacity}>
        <div className="grid-2 space-bottom">
          <Panel
            title="Review runway"
            meta={`THIS WEEK · ${teamName.toUpperCase()}`}
            presenter="runway"
            hint="Committed review minutes (open reviews + in-flight runs’ expected review) ÷ the team’s weekly review minutes. Dispatch queues at 85%."
          >
            <div className="runway-hero">
              <div className="row between">
                <div>
                  <div className="runway-number">
                    {runway ? Math.round(runway.utilization * 100) : 0}
                    <span>%</span>
                  </div>
                  <div className="muted small">
                    of {num(runway?.weeklyReviewMinutes ?? 0)} available review
                    minutes
                  </div>
                </div>
                <div className="mini-bars" aria-hidden="true">
                  {[18, 24, 20, 28, 23, 32, 30, 37, 34, 40].map((h, i) => (
                    <span key={i} style={{ height: h }} />
                  ))}
                </div>
              </div>
              <div
                className="runway-track"
                role="img"
                aria-label={`Runway utilization ${pct(runway?.utilization ?? 0)}`}
              >
                {Array.from({ length: 32 }, (_, i) => (
                  <span
                    key={i}
                    className={
                      i < Math.round((runway?.utilization ?? 0) * 32)
                        ? 'filled'
                        : ''
                    }
                  />
                ))}
              </div>
              <div className="row between small muted">
                <span>{num(runway?.demandMinutes ?? 0)} min committed</span>
                <span>Throttle at {pct(runway?.maxUtilization ?? 0.85)}</span>
              </div>
              <div className="notice space-top">
                <Icon name="clock" size={15} />
                <span>
                  <strong>{runway?.queued.length ?? 0} runs queued</strong> for
                  review capacity. Quality, not volume.
                </span>
              </div>
            </div>
          </Panel>
          <Panel
            title="Fleet right now"
            meta="5 AGENTS · 4 VENDORS"
            hint="Live count of runs in each lifecycle state across all agent vendors, from the runs API."
          >
            <div className="fleet-grid">
              {[
                [
                  'Executing',
                  runs.data?.items.filter((r) => r.state === 'executing')
                    .length ?? 0,
                  'green',
                ],
                [
                  'Paused · budget',
                  runs.data?.items.filter((r) => r.state === 'paused').length ??
                    0,
                  'amber',
                ],
                [
                  'Awaiting plan',
                  runs.data?.items.filter(
                    (r) => r.state === 'awaiting_plan_approval',
                  ).length ?? 0,
                  'purple',
                ],
                [
                  'Landing & review',
                  runs.data?.items.filter((r) =>
                    ['landing', 'in_review', 'auto_merge_pending'].includes(
                      r.state,
                    ),
                  ).length ?? 0,
                  '',
                ],
              ].map(([label, count, tone]) => (
                <Link to="/runs" key={label}>
                  <div className="fleet-number">{count}</div>
                  <div className="fleet-label">
                    <Badge tone={String(tone)}>●</Badge>
                    {label}
                  </div>
                </Link>
              ))}
            </div>
            <div className="panel-heading">
              <span className="muted small">
                Devin · Claude Code · Codex · Cursor
              </span>
              <Link className="text-button small" to="/runs">
                View fleet →
              </Link>
            </div>
          </Panel>
        </div>
      </QueryState>
      <Panel
        title="Needs your attention"
        meta={<Link to="/approvals">Open inbox →</Link>}
      >
        <div>
          {held && (
            <Link className="alert-row" to={`/runs/${held.id}`}>
              <span className="alert-icon">
                <Icon name="approvals" />
              </span>
              <div className="alert-content">
                <strong>Outbound request held after untrusted input</strong>
                <p>
                  {names.agent(held.agentId)} read public issue #881 → POST
                  paste.example requires approval.
                </p>
              </div>
              <Badge tone="red">Security</Badge>
              <Icon name="arrow" size={16} />
            </Link>
          )}
          {paused && (
            <Link className="alert-row" to={`/runs/${paused.id}`}>
              <span className="alert-icon">
                <Icon name="bolt" />
              </span>
              <div className="alert-content">
                <strong>
                  Cost breaker paused {names.agent(paused.agentId)}
                </strong>
                <p>
                  {money(paused.budget.spentUsd)} spent ·{' '}
                  {paused.budget.turnsWithoutProgress} turns without progress.
                  Extend the budget or re-dispatch.
                </p>
              </div>
              <Badge tone="amber">Budget</Badge>
              <Icon name="arrow" size={16} />
            </Link>
          )}
          {alerts.data?.items.map((a) => {
            const copy = ALERT_COPY[a.kind] ?? {
              detail:
                'Open the run to review this alert and decide the next action.',
              label: 'Attention',
              tone: 'amber',
            };
            return (
              <Link
                to={
                  a.kind === 'budget'
                    ? '/outcomes/spend'
                    : a.runId
                      ? `/runs/${a.runId}`
                      : '/runs'
                }
                key={a.id}
                className="alert-row"
              >
                <span className="alert-icon">
                  <Icon name="alert" />
                </span>
                <div className="alert-content">
                  <strong>{a.title}</strong>
                  <p>{copy.detail}</p>
                </div>
                <Badge tone={copy.tone}>{copy.label}</Badge>
                <Icon name="arrow" size={16} />
              </Link>
            );
          })}
        </div>
      </Panel>
      <div className="space-top">
        <div className="eyebrow">
          OBSERVED WINDOW · COMPUTED FROM RECORDED HISTORY
        </div>
        <div className="stats">
          <Stat
            label="Agent changes merged"
            hint="Count of agent-authored change sets with a merge recorded in the Outcomes window, summed across agent scorecards."
            value={num(merged)}
            detail="Agent-authored changes in Outcomes"
          />
          <Stat
            label="Cost / merged change"
            hint="Total metered spend (tokens, ACUs, premium requests, CI minutes, amortized seats) for the latest 7-day bucket ÷ agent changes merged in that bucket."
            value={money(outcomes.data?.series.costPerMerged.at(-1)?.usd ?? 0)}
            detail="Fully loaded spend · last 7 days"
          />
          <Stat
            label="Observed runs"
            hint="Number of runs in the Outcomes cohort, summed across agent scorecards."
            value={
              outcomes.data?.scorecards.reduce((n, c) => n + c.runs, 0) ?? 0
            }
            detail="Same cohort as Outcomes"
          />
          <Stat
            label="Bounced before review"
            hint="Arrivals the evidence gate returned to the agent (missing evidence or oversize) before any human was assigned."
            value={arrivals.data?.bouncedThisWeek ?? 0}
            detail="Missing evidence, not human time"
          />
        </div>
      </div>
      <Panel title="Review load" meta="CAPACITY IS A FIRST-CLASS CONSTRAINT">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Reviewer</th>
                <th>
                  Assigned{' '}
                  <MetricHint
                    label="Assigned"
                    text="Expected review minutes of open reviews currently assigned to this reviewer."
                  />
                </th>
                <th>
                  Capacity{' '}
                  <MetricHint
                    label="Capacity"
                    text="Weekly review minutes this person makes available (team setting)."
                  />
                </th>
                <th>
                  Load{' '}
                  <MetricHint
                    label="Load"
                    text="Assigned ÷ capacity. Over 100% routes new reviews to someone else."
                  />
                </th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {runway?.reviewers.map((r) => (
                <tr key={r.personId}>
                  <td>
                    <span className="avatar">
                      {names.person(r.personId)[0]}
                    </span>{' '}
                    {names.person(r.personId)}
                  </td>
                  <td>{Number(r.assignedMinutes.toFixed(1))} min</td>
                  <td>{r.capacityMinutes} min</td>
                  <td>{Number(r.loadPct.toFixed(1))}%</td>
                  <td>
                    <Badge tone={r.loadPct >= 85 ? 'amber' : 'green'}>
                      {r.loadPct >= 100
                        ? 'Over capacity'
                        : r.loadPct >= 85
                          ? 'At capacity'
                          : 'Available'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
