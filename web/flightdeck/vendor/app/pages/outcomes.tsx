import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { usePresenter } from '../presenter/presenter';
import { useData, useNames, useWorkspace, useRefresh } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Stat,
  money,
  pct,
  ActionButton,
  Empty,
  Icon,
  MetricHint,
  humanize,
} from '../components/ui';

const COHORT_LABELS: Record<string, string> = {
  agent: 'Agent-authored',
  ai_assisted: 'AI-assisted',
  human: 'Unassisted',
};

function AgentChangeFailureRate({
  agentId,
  from,
  to,
}: {
  agentId: string;
  from: string;
  to: string;
}) {
  const { team } = useWorkspace();
  const query = useData(
    'outcomes-agent',
    (headers) =>
      apiCall(ENDPOINTS.getOutcomes, {
        headers,
        query: { segment: 'agent', from, to, ...(team ? { team } : {}) },
      }),
    [from, to],
  );
  const row = query.data?.dora.find(
    (candidate) => candidate.segment === agentId,
  );
  return (
    <td className="muted">
      {query.isPending ? (
        'Loading…'
      ) : query.error ? (
        'Unavailable'
      ) : row && row.n > 0 ? (
        pct(row.changeFailureRate)
      ) : (
        <span title="No merged changes in this window">—</span>
      )}
    </td>
  );
}
function Chart({
  values,
  label,
  color = 'var(--accent)',
  unit,
}: {
  values: number[];
  label: string;
  color?: string;
  unit: string;
}) {
  const max = Math.max(...values, 1) * 1.15;
  const points = values
    .map(
      (v, i) =>
        `${20 + (i * 460) / Math.max(values.length - 1, 1)},${150 - (v / max) * 130}`,
    )
    .join(' ');
  return (
    <>
      <svg
        className="chart"
        viewBox="0 0 500 180"
        role="img"
        aria-label={`${label}: ${values.map((v) => `${v}${unit}`).join(', ')}`}
      >
        {[30, 70, 110, 150].map((y) => (
          <line key={y} x1="20" x2="480" y1={y} y2={y} className="chart-grid" />
        ))}
        <polygon
          points={`20,160 ${points} 480,160`}
          fill={color}
          opacity=".06"
        />
        <polyline
          points={points}
          fill="none"
          stroke={color}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {values.map((v, i) => (
          <circle
            key={i}
            cx={20 + (i * 460) / Math.max(values.length - 1, 1)}
            cy={150 - (v / max) * 130}
            r="3"
            fill={color}
          >
            <title>
              {v}
              {unit}
            </title>
          </circle>
        ))}
      </svg>
      <div className="chart-labels">
        <span>Nov 01</span>
        <span>Nov 03</span>
        <span>Nov 05</span>
        <span>Nov 07</span>
      </div>
    </>
  );
}
function IncidentPanel() {
  const { headers, team } = useWorkspace();
  const refresh = useRefresh();
  const names = useNames();
  const [params] = useSearchParams();
  const [selected, setSelected] = useState(params.get('trace') ?? '');
  const [reverted, setReverted] = useState(false);
  useEffect(() => {
    const trace = params.get('trace');
    if (trace) setSelected(trace);
  }, [params]);
  const incidents = useData('incidents', (h) =>
    apiCall(ENDPOINTS.listIncidents, {
      headers: h,
      query: team ? { team } : {},
    }),
  );
  const blast = useData(
    'blast-radius',
    (h) =>
      selected
        ? apiCall(ENDPOINTS.getBlastRadius, {
            params: { id: selected },
            headers: h,
          })
        : Promise.resolve(null),
    selected,
  );
  if (!incidents.data?.items.length) return null;
  return (
    <Panel
      className="incident-card space-top"
      title="Incident intelligence"
      presenter="incident"
      meta={<Badge tone="red">SEV2</Badge>}
    >
      <div className="panel-body">
        {incidents.data.items.map((i) => (
          <div key={i.id} className="row between">
            <div>
              <h3>{i.title}</h3>
              <p className="muted small">
                Linked to an agent-authored production deployment.
              </p>
            </div>
            <button onClick={() => setSelected(i.id)}>
              Trace blast radius
            </button>
          </div>
        ))}
        {selected && (
          <QueryState query={blast}>
            {blast.data && (
              <div className="space-top">
                <div
                  className="notice red space-bottom"
                  data-presenter="incident-trace"
                >
                  <Icon name="alert" />
                  Trace: deployment → change → run → policy → approver
                </div>
                {blast.data.runs.map((r) => (
                  <div className="grid-3 space-bottom" key={r.runId}>
                    <div>
                      <span className="muted small">Agent / model</span>
                      <p>
                        {names.agent(r.agentId)} · {r.model}
                      </p>
                    </div>
                    <div>
                      <span className="muted small">Policy</span>
                      <p>Version {r.policyVersion}</p>
                    </div>
                    <div>
                      <span className="muted small">Approvers</span>
                      <p>{r.approvers.map(names.person).join(', ')}</p>
                    </div>
                  </div>
                ))}
                {blast.data.changeSets.map((cs) => (
                  <ActionButton
                    key={cs.id}
                    disabled={reverted}
                    className="danger"
                    success="Simulated revert recorded"
                    action={() =>
                      refresh(async () => {
                        await apiCall(ENDPOINTS.revertChangeSet, {
                          params: { id: cs.id },
                          headers,
                        });
                        setReverted(true);
                      })
                    }
                  >
                    Revert linked change
                  </ActionButton>
                ))}
              </div>
            )}
          </QueryState>
        )}
      </div>
    </Panel>
  );
}
export function OutcomesPage() {
  const presenter = usePresenter();
  const [params] = useSearchParams();
  const incidentFirst = presenter.active && params.has('trace');
  const doraFirst = presenter.active && !incidentFirst;
  const names = useNames();
  const { team, org } = useWorkspace();
  const teamName = org?.teams.find((candidate) => candidate.id === team)?.name;
  const query = useData('outcomes', (h) =>
    apiCall(ENDPOINTS.getOutcomes, {
      headers: h,
      query: { segment: 'author_type', ...(team ? { team } : {}) },
    }),
  );
  const d = query.data;
  const dora = d && (
    <Panel
      title="DORA by author type"
      presenter="dora"
      className="space-top"
      meta="CODE TIME ≠ WAIT TIME"
    >
      <div className="table-scroll">
        <table className="outcomes-table">
          <thead>
            <tr>
              <th>Author</th>
              <th>
                Deploy frequency{' '}
                <MetricHint
                  label="Deploy frequency"
                  text="Merged changes per day for this author type."
                />
              </th>
              <th>
                Code time{' '}
                <MetricHint
                  label="Code time"
                  text="Median hours from dispatch (or first commit) to PR opened."
                />
              </th>
              <th>
                Wait time{' '}
                <MetricHint
                  label="Wait time"
                  text="Median hours from PR opened to first human review."
                />
              </th>
              <th>
                Review time{' '}
                <MetricHint
                  label="Review time"
                  text="Median hours from first review to merge."
                />
              </th>
              <th>
                CFR{' '}
                <MetricHint
                  label="CFR"
                  text="Change failure rate: merged changes linked to an incident or revert ÷ merged changes."
                />
              </th>
              <th>
                MTTR{' '}
                <MetricHint
                  label="MTTR"
                  text="Median hours from incident open to resolved."
                />
              </th>
              <th>Est. $/merged</th>
              <th>
                n{' '}
                <MetricHint label="n" text="Merged changes in this segment." />
              </th>
            </tr>
          </thead>
          <tbody>
            {d.dora.map((r) => (
              <tr key={r.segment}>
                <td>
                  <Badge tone={r.segment === 'agent' ? 'purple' : ''}>
                    {COHORT_LABELS[r.segment] ?? humanize(r.segment)}
                  </Badge>
                </td>
                <td>{r.deployFreqPerDay}/day</td>
                <td>{r.leadTime.codeH}h</td>
                <td>{r.leadTime.waitH}h</td>
                <td>{r.leadTime.reviewH}h</td>
                <td>{pct(r.changeFailureRate)}</td>
                <td>{r.mttrH}h</td>
                <td>
                  {r.estimatedUsdPerMerged === undefined
                    ? '—'
                    : money(r.estimatedUsdPerMerged)}
                </td>
                <td className="muted">{r.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
  return (
    <>
      <PageHeader
        title="Outcomes"
        eyebrow="AFTER THE MERGE, THE PROOF"
        description="The economics and reliability of your agent fleet. Not vanity velocity."
      >
        <Badge>Last 30 days</Badge>
        <Badge tone="amber">Illustrative seed data</Badge>
      </PageHeader>
      {incidentFirst && <IncidentPanel key={team} />}
      <QueryState query={query}>
        {d && (
          <>
            {doraFirst && dora}
            <div className="stats">
              <Stat
                label="Merged agent changes"
                hint="Count of agent-authored change sets with a merge recorded in the window, summed across agent scorecards."
                value={d.scorecards.reduce((s, c) => s + c.merged, 0)}
                detail={`${d.scorecards.reduce((s, c) => s + c.n, 0)} observed runs`}
              />
              <Stat
                label="Cost / merged change"
                hint="Total metered spend (tokens, ACUs, premium requests, CI minutes, amortized seats) for the latest 7-day bucket ÷ agent changes merged in that bucket."
                value={money(d.series.costPerMerged.at(-1)?.usd ?? 0)}
                detail="Fully loaded spend · last 7 days"
              />
              <Stat
                label="Agent deploy frequency"
                hint="Merged agent-authored changes per day over the window (DORA deployment frequency, segmented by author type)."
                value={`${d.dora[0]?.deployFreqPerDay ?? 0}/day`}
                detail="Compared with human-authored changes"
              />
              <Stat
                label="Change failure rate"
                hint="Agent-authored merged changes later linked to an incident or revert ÷ all agent-authored merged changes."
                value={pct(d.dora[0]?.changeFailureRate ?? 0)}
                detail="No productivity uplift claims"
              />
            </div>
            <div className="grid-2 space-bottom">
              <Panel
                title="Cost per merged change"
                meta="USD"
                hint="Per 7-day bucket: all metered agent spend ÷ agent changes merged in that bucket. Headline is the latest bucket."
              >
                <div className="panel-body">
                  <div className="chart-summary">
                    <strong>
                      {money(d.series.costPerMerged.at(-1)?.usd ?? 0)}
                    </strong>
                    <span className="chart-legend">
                      ● Agent-authored changes
                    </span>
                  </div>
                  <Chart
                    values={d.series.costPerMerged.map((p) => p.usd)}
                    label="Cost per merged change"
                    unit=" USD"
                  />
                </div>
              </Panel>
              <Panel
                title="Review runway utilization"
                meta={teamName?.toUpperCase() ?? 'ALL TEAMS'}
                hint="Per bucket: committed review minutes ÷ weekly review minutes for the selected team scope. Headline is the latest bucket."
              >
                <div className="panel-body">
                  <div className="chart-summary">
                    <strong>
                      {d.series.runwayUtilization.at(-1)?.pct ?? 0}%
                    </strong>
                    <span className="chart-legend">● Committed capacity</span>
                  </div>
                  <Chart
                    values={d.series.runwayUtilization.map((p) => p.pct)}
                    label="Review runway utilization"
                    color="var(--green)"
                    unit="%"
                  />
                </div>
              </Panel>
            </div>
            <Panel
              title="Agent scorecard"
              meta={`CONFIDENCE: ${d.scorecards.reduce((sum, row) => sum + row.n, 0)} OBSERVED RUNS`}
            >
              <div className="table-scroll">
                <table className="outcomes-table">
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>
                        Runs (n){' '}
                        <MetricHint
                          label="Runs (n)"
                          text="Observed runs for this agent in the window; small n means low confidence."
                        />
                      </th>
                      <th>
                        Merged{' '}
                        <MetricHint
                          label="Merged"
                          text="Runs whose change set merged."
                        />
                      </th>
                      <th>
                        Accept{' '}
                        <MetricHint
                          label="Accept"
                          text="Merged ÷ change sets submitted for review."
                        />
                      </th>
                      <th>
                        $/merged{' '}
                        <MetricHint
                          label="$/merged"
                          text="Metered spend for this agent ÷ its merged changes."
                        />
                      </th>
                      <th>
                        Review min{' '}
                        <MetricHint
                          label="Review min"
                          text="Human review minutes recorded on its merged changes ÷ merged changes."
                        />
                      </th>
                      <th>
                        Revert{' '}
                        <MetricHint
                          label="Revert"
                          text="Merged changes later reverted ÷ merged changes."
                        />
                      </th>
                      <th>
                        Bounce{' '}
                        <MetricHint
                          label="Bounce"
                          text="Arrivals returned by the evidence gate ÷ arrivals."
                        />
                      </th>
                      <th>
                        CFR{' '}
                        <MetricHint
                          label="Agent CFR"
                          text="This agent’s merged changes linked to an incident or revert ÷ its merged changes in this window, from DORA segmented by agent."
                        />
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.scorecards.map((c) => (
                      <tr key={c.agentId}>
                        <td>
                          <strong>{names.agent(c.agentId)}</strong>
                        </td>
                        <td className="muted">{c.n}</td>
                        <td>{c.merged}</td>
                        <td>
                          <Badge tone={c.acceptRate > 0.65 ? 'green' : 'amber'}>
                            {pct(c.acceptRate)}
                          </Badge>
                        </td>
                        <td>{money(c.usdPerMerged)}</td>
                        <td>{c.reviewMinPerMerged.toFixed(1)}m</td>
                        <td className="muted">{pct(c.revertRate)}</td>
                        <td className="muted">{pct(c.bounceRate)}</td>
                        <AgentChangeFailureRate
                          agentId={c.agentId}
                          from={d.from}
                          to={d.to}
                        />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!d.scorecards.length && (
                <Empty
                  title="No outcomes yet"
                  text="Merged changes will populate this scorecard."
                />
              )}
            </Panel>
            {!doraFirst && dora}
            <p className="pill-note space-top">
              Seeded rates are illustrative, not benchmarks. Small samples are
              directional. These measures do not establish causation or “%
              productivity gained.” Cohort cost includes agent spend plus
              author/review effort at an illustrative $90/hour; not vendor
              invoices.
            </p>
          </>
        )}
      </QueryState>
      {!incidentFirst && <IncidentPanel key={team} />}
    </>
  );
}
