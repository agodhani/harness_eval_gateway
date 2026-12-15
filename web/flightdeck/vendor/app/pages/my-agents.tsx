import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData } from '../workspace';
import {
  Badge,
  Empty,
  PageHeader,
  Panel,
  QueryState,
  Stat,
  humanize,
  money,
  shortId,
} from '../components/ui';

const holdTone = (kind: string) =>
  kind === 'bounced' || kind === 'blocked' ? 'red' : 'amber';

export function MyAgentsPage() {
  const me = useData('developer-me', (headers) =>
    apiCall(ENDPOINTS.getDeveloperMe, { headers }),
  );
  const [allRuns, setAllRuns] = useState(false);
  const d = me.data;
  const active = d?.runs.filter((r) => r.active) ?? [];
  const recent = d?.runs.filter((r) => !r.active).slice(0, 10) ?? [];
  const shownRuns = allRuns ? (d?.runs ?? []) : [...active, ...recent];
  const shownLanding = (d?.landing ?? [])
    .filter((l) => !l.mergedAt)
    .concat((d?.landing ?? []).filter((l) => l.mergedAt).slice(0, 5));
  return (
    <div className="stack">
      <PageHeader
        title="My agents"
        eyebrow="DEVELOPER · MY RUNS"
        description="Your agents in flight, what is waiting on you, and what they cost."
      >
        <Link className="button secondary" to="/me/digest">
          Weekly digest
        </Link>
      </PageHeader>
      <QueryState query={me}>
        {d && (
          <>
            <div className="stats">
              <Stat
                label="Active runs"
                value={active.length}
                detail={`${d.runs.length} runs dispatched by ${d.personName}`}
                hint="Runs you dispatched that are not merged, deployed, reverted, abandoned or bounced."
              />
              <Stat
                label="Holds"
                value={d.holds.length}
                detail={`${d.holds.filter((h) => h.needsMe).length} need your action`}
                tone={d.holds.length ? 'amber' : undefined}
                hint="Pending approvals, unmet gate evidence, budget pauses, blocks and bounces on your runs."
              />
              <Stat
                label="Spend this week"
                value={money(d.spend.weekUsd)}
                detail={`${money(d.spend.monthUsd)} in the last 30 days`}
                hint="Sum of recorded cost events (tokens, ACUs, premium requests, CI minutes) on your runs in the trailing 7 days."
              />
              <Stat
                label="Active run spend"
                value={money(d.spend.activeUsd)}
                detail="Cost so far on runs still in flight"
                hint="All recorded cost events on your currently active runs."
              />
            </div>
            <div className="grid-2">
              <Panel
                title="Holds needing action"
                meta="Open the run to approve, fix or resubmit"
              >
                {d.holds.length ? (
                  <ul className="dev-list" aria-label="Holds needing action">
                    {d.holds.map((h) => (
                      <li key={`${h.runId}-${h.kind}-${h.approvalId ?? ''}`}>
                        <div className="row between">
                          <Link
                            className="table-link mono small"
                            to={`/runs/${h.runId}`}
                          >
                            {shortId(h.runId)}
                          </Link>
                          <Badge tone={holdTone(h.kind)}>
                            {humanize(h.kind)}
                          </Badge>
                        </div>
                        <p>{h.headline}</p>
                        <p className="muted small">
                          {h.ruleId ? `Rule ${h.ruleId} · ` : ''}
                          {h.needsMe ? 'Needs you' : 'Waiting on reviewers'} ·
                          run <code>fd why {h.runId}</code>
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No holds" text="Nothing is waiting on you." />
                )}
              </Panel>
              <Panel title="Tips" meta="From your recent runs">
                <ul className="dev-list" aria-label="Tips">
                  {d.tips.map((t) => (
                    <li key={t.id}>
                      {t.href ? <Link to={t.href}>{t.text}</Link> : t.text}
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
            <Panel
              title="My runs"
              meta={
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => setAllRuns((v) => !v)}
                >
                  {allRuns
                    ? `Show active + recent`
                    : `Show all ${d.runs.length} runs`}
                </button>
              }
            >
              {d.runs.length ? (
                <div className="table-scroll">
                  <table aria-label="My runs">
                    <thead>
                      <tr>
                        <th scope="col">Run</th>
                        <th scope="col">Ticket</th>
                        <th scope="col">Agent</th>
                        <th scope="col">State</th>
                        <th scope="col">Cost / budget</th>
                        <th scope="col">Updated</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownRuns.map((r) => (
                        <tr key={r.id}>
                          <th scope="row">
                            <Link
                              className="table-link mono small"
                              to={`/runs/${r.id}`}
                            >
                              {shortId(r.id)}
                            </Link>
                          </th>
                          <td>{r.ticketTitle}</td>
                          <td>
                            {r.agentName}{' '}
                            <span className="muted small">{r.model}</span>
                          </td>
                          <td>
                            <Badge
                              tone={r.held ? 'amber' : r.active ? 'purple' : ''}
                            >
                              {humanize(r.state)}
                            </Badge>
                            {r.holdReason && (
                              <div className="muted small">{r.holdReason}</div>
                            )}
                          </td>
                          <td>
                            {money(r.costUsd)} / {money(r.budgetUsd)}
                          </td>
                          <td className="muted small">
                            {r.updatedAt.slice(0, 16).replace('T', ' ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="No runs yet"
                  text="Dispatch a ticket from Pre-flight to see it here."
                />
              )}
            </Panel>
            <Panel title="My landing cards" meta="Change sets from your runs">
              {d.landing.length ? (
                <div className="table-scroll">
                  <table aria-label="My landing cards">
                    <thead>
                      <tr>
                        <th scope="col">Change</th>
                        <th scope="col">CI</th>
                        <th scope="col">Lane</th>
                        <th scope="col">Gate</th>
                        <th scope="col">Missing evidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownLanding.map((l) => (
                        <tr key={l.changeSetId}>
                          <th scope="row">
                            <Link to={`/changesets/${l.changeSetId}`}>
                              {l.title}
                            </Link>
                          </th>
                          <td>
                            <Badge
                              tone={
                                l.ciStatus === 'green'
                                  ? 'green'
                                  : l.ciStatus === 'red'
                                    ? 'red'
                                    : 'amber'
                              }
                            >
                              {humanize(l.ciStatus)}
                            </Badge>
                          </td>
                          <td>{l.lane ? humanize(l.lane) : '—'}</td>
                          <td>
                            {l.mergedAt
                              ? 'Merged'
                              : l.passed === undefined
                                ? 'Not evaluated'
                                : l.passed
                                  ? 'Passed'
                                  : 'Blocked'}
                          </td>
                          <td className="small">
                            {l.missing.length ? l.missing.join(', ') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="No change sets"
                  text="Landing cards appear once your agents submit changes."
                />
              )}
            </Panel>
          </>
        )}
      </QueryState>
    </div>
  );
}
