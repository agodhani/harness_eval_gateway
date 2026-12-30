import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useNames } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Empty,
  money,
  humanize,
  shortId,
  MetricHint,
} from '../components/ui';
export function RunsPage() {
  const { team } = useWorkspace();
  const names = useNames();
  const [filter, setFilter] = useState('all');
  const query = useData('runs', (h) =>
    apiCall(ENDPOINTS.listRuns, { headers: h, query: team ? { team } : {} }),
  );
  const items =
    query.data?.items.filter((r) => filter === 'all' || r.state === filter) ??
    [];
  return (
    <>
      <PageHeader
        title="Runs"
        eyebrow="IN-FLIGHT OPERATIONS"
        description="Every agent, every decision, every dollar. One black box per run."
      >
        <Link className="button primary" to="/preflight">
          Dispatch a run
        </Link>
      </PageHeader>
      <div className="toolbar">
        <div className="tabs">
          {['all', 'executing', 'paused', 'queued_for_runway'].map((s) => (
            <button
              key={s}
              className={filter === s ? 'selected' : ''}
              onClick={() => setFilter(s)}
            >
              {humanize(s)}
            </button>
          ))}
        </div>
        <span className="small muted">Live updates via SSE</span>
      </div>
      <QueryState query={query}>
        <Panel
          title="Fleet activity"
          meta={`${items.length} runs`}
          hint="Runs visible to this team, newest first; counts update live over SSE."
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Run</th>
                  <th>Agent</th>
                  <th>State</th>
                  <th>Trust</th>
                  <th>
                    Spend / budget{' '}
                    <MetricHint
                      label="Spend / budget"
                      text="Sum of metered cost events for the run ÷ its USD cap."
                    />
                  </th>
                  <th>
                    Progress breaker{' '}
                    <MetricHint
                      label="Progress breaker"
                      text="Consecutive turns with no progress event ÷ the limit that pauses the run."
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link
                        className="table-link mono small"
                        to={`/runs/${r.id}`}
                      >
                        {shortId(r.id)} →
                      </Link>
                      <span className="secondary">
                        Dispatched by {names.person(r.dispatchedBy)}
                      </span>
                    </td>
                    <td>
                      {names.agent(r.agentId)}
                      <span className="secondary">{r.model}</span>
                    </td>
                    <td>
                      <Badge
                        tone={
                          r.state === 'paused'
                            ? 'amber'
                            : r.state === 'executing'
                              ? 'green'
                              : 'purple'
                        }
                      >
                        {humanize(r.state)}
                      </Badge>
                    </td>
                    <td>
                      <Badge tone={r.taint.level === 'clean' ? '' : 'red'}>
                        {r.taint.level === 'clean' ? 'Clean' : 'Untrusted'}
                      </Badge>
                    </td>
                    <td>
                      {money(r.budget.spentUsd)}{' '}
                      <span className="dim">/ {money(r.budget.maxUsd)}</span>
                    </td>
                    <td
                      className={
                        r.budget.turnsWithoutProgress >=
                        r.budget.maxTurnsWithoutProgress
                          ? 'warning'
                          : 'muted'
                      }
                    >
                      {r.budget.turnsWithoutProgress} /{' '}
                      {r.budget.maxTurnsWithoutProgress} turns
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!items.length && (
            <Empty
              title="No runs in this state"
              text="Try another filter or dispatch a new run."
            />
          )}
        </Panel>
      </QueryState>
    </>
  );
}
