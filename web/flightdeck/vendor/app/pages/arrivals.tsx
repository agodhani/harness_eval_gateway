import { Link } from 'react-router-dom';
import { ENDPOINTS, LANES } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useRefresh, useNames } from '../workspace';
import {
  PageHeader,
  Badge,
  QueryState,
  Empty,
  ActionButton,
  Stat,
  Icon,
  humanize,
  pct,
} from '../components/ui';
export function ArrivalsPage() {
  const { team, headers } = useWorkspace();
  const refresh = useRefresh();
  const names = useNames();
  const query = useData('arrivals', (h) =>
    apiCall(ENDPOINTS.getArrivals, { headers: h, query: team ? { team } : {} }),
  );
  const d = query.data;
  const runways = d?.runways ?? (d ? [d.runway] : []);
  const utilization =
    runways.reduce((n, r) => n + r.demandMinutes, 0) /
    Math.max(
      1,
      runways.reduce((n, r) => n + r.weeklyReviewMinutes, 0),
    );
  return (
    <>
      <PageHeader
        title="Arrivals"
        eyebrow="CONTROLLED LANDING"
        description="Evidence first. Route the right changes to the right humans."
      >
        <Badge tone="purple">
          Triage owner · {names.person(d?.triageOwnerId)}
        </Badge>
      </PageHeader>
      <QueryState query={query}>
        {d && (
          <>
            <div className="stats" data-presenter="arrivals">
              <Stat
                label="Review runway"
                hint="Committed review minutes ÷ weekly review minutes for the selected team. New dispatches queue at 85%."
                value={pct(utilization)}
                detail="Dispatch waits at 85%"
              />
              <Stat
                label="Human review queue"
                hint="Arrivals currently in the standard, high-risk and triage lanes — the changes that need a human reviewer."
                value={
                  d.lanes.standard.length +
                  d.lanes.high_risk.length +
                  d.lanes.triage.length
                }
                detail="Standard + high risk + triage"
              />
              <Stat
                label="Auto-merge eligible"
                hint="T0/T1 arrivals with all required evidence verified from the ledger or CI; they merge after a 30-minute cancel window."
                value={d.lanes.auto_merge.length}
                detail="T0/T1 · 30-minute cancel window"
              />
              <Stat
                label="Bounced before review"
                hint="Arrivals the evidence gate returned to the agent (missing evidence or oversize) before any human was assigned."
                value={d.bouncedThisWeek}
                detail={d.topBounceReasons[0]?.reason ?? 'No missing evidence'}
              />
            </div>
            {LANES.map((lane) => (
              <section key={lane} aria-label={`${humanize(lane)} lane`}>
                <div className="lane-header">
                  <span
                    className={
                      lane === 'high_risk'
                        ? 'warning'
                        : lane === 'auto_merge'
                          ? 'success'
                          : 'muted'
                    }
                  >
                    <Icon
                      name={
                        lane === 'bounced'
                          ? 'alert'
                          : lane === 'auto_merge'
                            ? 'check'
                            : 'arrivals'
                      }
                      size={14}
                    />
                  </span>
                  <h2>{humanize(lane)}</h2>
                  <Badge>{d.lanes[lane].length}</Badge>
                  <span className="small dim">
                    {lane === 'auto_merge'
                      ? 'Verified evidence · simulated merges only'
                      : lane === 'bounced'
                        ? 'Never reached a human'
                        : lane === 'high_risk'
                          ? 'CODEOWNER + a second reviewer'
                          : ''}
                  </span>
                </div>
                <div className="panel">
                  {d.lanes[lane].map((item) => (
                    <div className="lane-row" key={item.changeSet.id}>
                      <span className="mono small muted">
                        {item.changeSet.prNumber
                          ? `#${item.changeSet.prNumber}`
                          : 'No PR yet'}
                      </span>
                      <div className="lane-title">
                        <Link to={`/changesets/${item.changeSet.id}`}>
                          {item.changeSet.title}
                        </Link>
                        <p>
                          {names.agent(item.agentId)} ·{' '}
                          {item.changeSet.files.length} files ·{' '}
                          {item.gate
                            ? item.gate.passed
                              ? 'Gate passed'
                              : `Gate bounced · ${item.gate.missing.length ? item.gate.missing.map(humanize).join(', ') : item.gate.reasons.join(', ') || 'Evidence required'}`
                            : 'Gate not evaluated'}
                        </p>
                      </div>
                      <Badge
                        tone={
                          lane === 'high_risk'
                            ? 'amber'
                            : lane === 'auto_merge'
                              ? 'green'
                              : ''
                        }
                      >
                        {item.tier.split('_')[0]}
                      </Badge>
                      <span className="small muted">
                        {Number(item.estMinutes.toFixed(1))}m →{' '}
                        {item.assignees.map(names.person).join(', ') ||
                          'No owner'}
                      </span>
                      {lane === 'auto_merge' ? (
                        <ActionButton
                          success="Auto-merge held"
                          action={() =>
                            refresh(() =>
                              apiCall(ENDPOINTS.holdAutoMerge, {
                                params: { id: item.changeSet.id },
                                headers,
                              }),
                            )
                          }
                        >
                          Hold
                        </ActionButton>
                      ) : (
                        <Link
                          className="button"
                          to={`/changesets/${item.changeSet.id}`}
                        >
                          Review <Icon name="arrow" size={12} />
                        </Link>
                      )}
                    </div>
                  ))}
                  {!d.lanes[lane].length && (
                    <Empty
                      title="Lane clear"
                      text="No changes waiting in this lane."
                    />
                  )}
                </div>
              </section>
            ))}
          </>
        )}
      </QueryState>
    </>
  );
}
