import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ENDPOINTS, type TicketWithReadiness } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { usePresenter } from '../presenter/presenter';
import { useData, useWorkspace, useRefresh } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Progress,
  Empty,
  ActionButton,
  Icon,
  money,
  pct,
  MetricHint,
} from '../components/ui';

function Dispatch({
  item,
  close,
}: {
  item: TicketWithReadiness;
  close: () => void;
}) {
  const { org, headers } = useWorkspace();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const [agent, setAgent] = useState(org?.agents[0]?.id ?? '');
  const [budget, setBudget] = useState(15);
  const [turns, setTurns] = useState(8);
  const preview = useData(
    'dispatch-preview',
    (h) =>
      apiCall(ENDPOINTS.dispatchPreview, {
        body: { ticketId: item.ticket.id, agentId: agent },
        headers: h,
      }),
    [item.ticket.id, agent],
  );
  if (item.readiness.eligibility === 'human_only')
    return (
      <Panel
        className="drawer"
        title={`${item.ticket.externalKey} · Not ready for an agent`}
        meta={<button onClick={close}>Close</button>}
      >
        <div className="panel-body">
          <p className="muted small space-bottom">
            Groom this ticket before spending agent budget. A human should
            clarify the scope.
          </p>
          {item.readiness.checks.map((c) => (
            <div className="check-row" key={c.key}>
              <span className={c.passed ? 'success' : 'action-error'}>
                {c.passed ? '✓' : '✕'}
              </span>
              {c.hint}
            </div>
          ))}
        </div>
      </Panel>
    );
  return (
    <Panel
      className="drawer"
      title={`Dispatch ${item.ticket.externalKey}`}
      meta={<button onClick={close}>Cancel</button>}
    >
      <div className="panel-body stack">
        <div className="form-grid">
          <label className="field">
            Agent
            <select
              aria-label="Dispatch agent"
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
            >
              {org?.agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Budget (USD)
            <input
              aria-label="Budget (USD)"
              type="number"
              min="1"
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value))}
            />
          </label>
          <label className="field">
            Turns without progress
            <input
              aria-label="Turns without progress"
              type="number"
              min="1"
              value={turns}
              onChange={(e) => setTurns(Number(e.target.value))}
            />
          </label>
        </div>
        <QueryState query={preview}>
          <div className="grid-3">
            {[
              ['Expected review', `${preview.data?.estReviewMinutes} min`],
              [
                'Expected cost',
                `${money(preview.data?.estCostUsd.p50 ?? 0)} · n=${preview.data?.estCostUsd.n}`,
              ],
              ['Success rate', pct(preview.data?.successRate ?? 0)],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="muted small">
                  {label}
                  <MetricHint label={label!} text={FORECAST_HINTS[label!]!} />
                </div>
                <h3>{value}</h3>
              </div>
            ))}
          </div>
          {preview.data?.overlaps.map((o) => (
            <div className="notice amber" key={o.id}>
              <Icon name="alert" size={16} />
              {o.detail}
            </div>
          ))}
          <div className="row between">
            <span className="muted small">
              Runway after dispatch: {pct(preview.data?.runwayAfter ?? 0)}
              <MetricHint
                label="Runway after dispatch"
                text="(Committed review minutes + this run's expected review) ÷ weekly review minutes. Above 85% the run queues."
              />{' '}
              {preview.data?.wouldQueue
                ? '· queues for runway'
                : '· within capacity'}
            </span>
            <ActionButton
              className="primary"
              disabled={!agent || budget <= 0 || turns <= 0 || !preview.data}
              action={() =>
                refresh(async () => {
                  const result = await apiCall(ENDPOINTS.createRun, {
                    body: {
                      ticketId: item.ticket.id,
                      agentId: agent,
                      budget: {
                        maxUsd: budget,
                        maxTurnsWithoutProgress: turns,
                      },
                    },
                    headers,
                  });
                  navigate(`/runs/${result.run.id}`);
                })
              }
            >
              Confirm dispatch <Icon name="arrow" size={14} />
            </ActionButton>
          </div>
        </QueryState>
      </div>
    </Panel>
  );
}
const FORECAST_HINTS: Record<string, string> = {
  'Expected review':
    'Median human review minutes for past changes with similar size, paths and risk tier.',
  'Expected cost':
    'Median (p50) metered spend of past runs by this agent on similar tickets; n is the sample size.',
  'Success rate': 'Share of those similar past runs whose change set merged.',
};

export function PreflightPage() {
  const presenter = usePresenter();
  const { team } = useWorkspace();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<TicketWithReadiness>();
  const query = useData('tickets', (h) =>
    apiCall(ENDPOINTS.listTickets, {
      headers: h,
      query: { limit: 200, ...(team ? { team } : {}) },
    }),
  );
  const items =
    query.data?.items.filter(
      (i) =>
        (filter === 'all' ||
          (filter === 'ready'
            ? i.readiness.eligibility !== 'human_only'
            : i.readiness.eligibility === 'human_only')) &&
        `${i.ticket.externalKey} ${i.ticket.title}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    ) ?? [];
  if (presenter.active)
    items.sort(
      (a, b) =>
        Number(b.ticket.externalKey === 'ENG-160') -
        Number(a.ticket.externalKey === 'ENG-160'),
    );
  return (
    <>
      <PageHeader
        title="Pre-flight"
        eyebrow="DISPATCH WITH INTENT"
        description="Send agents well-scoped work. Catch ambiguity before it becomes spend."
      >
        <Badge tone="purple">Readiness before velocity</Badge>
      </PageHeader>
      <div className="toolbar">
        <div className="tabs">
          {[
            ['all', 'All tickets'],
            ['ready', 'Agent-ready'],
            ['human', 'Needs grooming'],
          ].map(([v, label]) => (
            <button
              key={v}
              className={filter === v ? 'selected' : ''}
              onClick={() => setFilter(v!)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          aria-label="Search tickets"
          placeholder="Search tickets…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <QueryState query={query}>
        <Panel
          title="Backlog"
          meta={`${items.length} ${items.length === 1 ? 'ticket' : 'tickets'}`}
          presenter="backlog"
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Ticket</th>
                  <th>
                    Ready{' '}
                    <MetricHint
                      label="Ready"
                      text="Readiness score 0–100: acceptance criteria, linked files, test plan and ambiguity checks on the ticket."
                    />
                  </th>
                  <th>Eligibility</th>
                  <th>
                    Review{' '}
                    <MetricHint
                      label="Review"
                      text="Forecast human review minutes from similar past changes."
                    />
                  </th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.ticket.id}
                    data-presenter={
                      item.ticket.externalKey === 'ENG-160'
                        ? 'narrated-ticket'
                        : undefined
                    }
                  >
                    <td className="mono muted small">
                      {item.ticket.externalKey}
                    </td>
                    <td>
                      <strong>{item.ticket.title}</strong>
                      <span className="secondary">
                        {item.ticket.labels.join(' · ')}
                      </span>
                    </td>
                    <td>
                      <div className="readiness">
                        <span
                          className={
                            item.readiness.score < 50 ? 'warning' : 'success'
                          }
                        >
                          {item.readiness.score}
                        </span>
                        <Progress
                          label="Readiness"
                          value={item.readiness.score}
                          tone={item.readiness.score < 50 ? 'amber' : 'green'}
                        />
                      </div>
                    </td>
                    <td>
                      <Badge
                        tone={
                          item.readiness.eligibility === 'human_only'
                            ? 'amber'
                            : item.readiness.eligibility === 'agent_ok'
                              ? 'green'
                              : 'purple'
                        }
                      >
                        {item.readiness.eligibility === 'human_only'
                          ? 'Human only'
                          : item.readiness.eligibility === 'agent_ok'
                            ? 'Agent-ready'
                            : 'Plan approval'}
                      </Badge>
                    </td>
                    <td className="muted">
                      {item.estReviewMinutes
                        ? `${item.estReviewMinutes}m`
                        : '—'}
                    </td>
                    <td>
                      <button onClick={() => setSelected(item)}>
                        {item.readiness.eligibility === 'human_only'
                          ? 'Groom'
                          : 'Dispatch'}{' '}
                        <Icon name="arrow" size={12} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!items.length && (
            <Empty
              title="No matching tickets"
              text="Try another search or team."
            />
          )}
        </Panel>
      </QueryState>
      {selected && (
        <Dispatch
          key={selected.ticket.id}
          item={selected}
          close={() => setSelected(undefined)}
        />
      )}
      <p className="pill-note space-top">
        Readiness combines acceptance criteria, scoped paths, test plans,
        ambiguity, and ownership. Sensitive areas always need an approved plan.
      </p>
    </>
  );
}
