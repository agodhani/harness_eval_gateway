import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ENDPOINTS, type ChangeSet } from '@flightdeck/contracts';
import { DiffPreview } from '../components/diff-preview';
import { RunTraceTabs, RunTraceOverview } from './run-trace';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useNames, useRefresh } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  Progress,
  ActionButton,
  money,
  humanize,
  shortId,
  Icon,
} from '../components/ui';
function RunChangePreview({
  changeSet,
  tier,
}: {
  changeSet: ChangeSet;
  tier?: import('@flightdeck/contracts').RiskTier;
}) {
  const card = useData(
    'landing-card',
    (h) =>
      apiCall(ENDPOINTS.getLandingCard, {
        params: { id: changeSet.id },
        headers: h,
      }),
    changeSet.id,
  );
  return (
    <Panel
      className="space-top"
      title="Change preview"
      meta={
        <Link className="text-button" to={`/changesets/${changeSet.id}`}>
          Open landing card →
        </Link>
      }
    >
      <DiffPreview
        files={changeSet.files}
        tier={card.data?.risk.tier ?? tier ?? 'T2_standard'}
        evidence={card.data?.evidence.items ?? []}
        whereToLook={card.data?.whereToLook}
      />
    </Panel>
  );
}
export function RunDetailPage() {
  const { id = '' } = useParams();
  const { headers, org } = useWorkspace();
  const names = useNames();
  const refresh = useRefresh();
  const navigate = useNavigate();
  const [payload, setPayload] = useState(false);
  const [agent, setAgent] = useState('');
  const query = useData(
    'run',
    (h) => apiCall(ENDPOINTS.getRun, { params: { id }, headers: h }),
    id,
  );
  const data = query.data;
  const run = data?.run;
  return (
    <>
      <PageHeader
        title="Run detail"
        eyebrow="THE BLACK BOX"
        description={
          data
            ? `${data.ticket.externalKey} · ${data.ticket.title}`
            : 'Loading run facts…'
        }
      >
        <Link className="button" to="/runs">
          ← All runs
        </Link>
        {run && (
          <Badge tone={run.state === 'paused' ? 'amber' : 'green'}>
            {humanize(run.state)}
          </Badge>
        )}
      </PageHeader>
      <RunTraceTabs runId={id} />
      <RunTraceOverview query={query}>
        {data && run && (
          <>
            <div className="notice space-bottom">
              <span className="mono">{shortId(run.id)}</span>
              <span>
                · {data.agent.name} · {run.model}
              </span>
              <span className="muted">
                Policy is recorded per action in the ledger
              </span>
            </div>
            {run.taint.level !== 'clean' && (
              <div className="notice red space-bottom">
                <Icon name="approvals" />
                <div>
                  <strong>UNTRUSTED INPUT · outbound writes held</strong>
                  <p className="small">
                    {run.taint.sources.map((s) => s.ref).join(' · ')}. Taint
                    never resets within a run.
                  </p>
                </div>
              </div>
            )}
            <div className="detail-grid">
              <Panel title="Decision timeline" meta="SIGNED · APPEND-ONLY">
                {data.timeline.map((event, i) => (
                  <div className="timeline-row" key={`${event.seq}-${i}`}>
                    <span className="small dim mono">
                      {new Date(event.at).toISOString().slice(11, 16)}
                    </span>
                    <span className="timeline-dot" />
                    <div className="timeline-copy">
                      <strong>{event.type}</strong>
                      <p>{event.summary}</p>
                      <span className="small dim">
                        {event.actor.type} ·{' '}
                        {event.actor.type === 'person'
                          ? names.person(event.actor.id)
                          : event.actor.type === 'agent'
                            ? names.agent(event.actor.id)
                            : humanize(event.actor.id)}{' '}
                        · #{event.seq}{' '}
                        {event.sigValid ? '· ✓ signature verified' : ''}
                      </span>
                    </div>
                    {event.decision && (
                      <Badge
                        tone={
                          event.decision.effect === 'deny'
                            ? 'red'
                            : event.decision.effect === 'require_approval'
                              ? 'amber'
                              : 'green'
                        }
                      >
                        {event.decision.effect === 'require_approval'
                          ? 'HOLD'
                          : event.decision.effect.toUpperCase()}
                      </Badge>
                    )}
                  </div>
                ))}
                {data.actions.some((a) => a.kind === 'net.egress') && (
                  <div className="panel-body">
                    <button onClick={() => setPayload(!payload)}>
                      {payload ? 'Hide' : 'View'} redacted payload
                    </button>
                    {payload && (
                      <pre className="code-block space-top">
                        {JSON.stringify(
                          data.actions.find((a) => a.kind === 'net.egress')
                            ?.meta,
                          null,
                          2,
                        )}
                      </pre>
                    )}
                  </div>
                )}
              </Panel>
              <div className="stack">
                <Panel
                  title="Run budget"
                  meta={<Icon name="bolt" size={15} />}
                  presenter="budget"
                  hint="Spend is the sum of metered cost events for this run. The breaker pauses at the USD cap or after N consecutive turns with no progress event."
                >
                  <div className="panel-body">
                    <div className="chart-summary">
                      <strong>{money(run.budget.spentUsd)}</strong>
                      <span className="muted small">
                        of {money(run.budget.maxUsd)}
                      </span>
                    </div>
                    <Progress
                      label="Budget used"
                      value={(100 * run.budget.spentUsd) / run.budget.maxUsd}
                      tone={run.state === 'paused' ? 'amber' : ''}
                    />
                    <div className="kv space-top">
                      <span className="muted">No-progress turns</span>
                      <strong>
                        {run.budget.turnsWithoutProgress} /{' '}
                        {run.budget.maxTurnsWithoutProgress}
                      </strong>
                    </div>
                    {Object.entries(data.costs.bySource)
                      .filter(([, n]) => n > 0)
                      .map(([source, n]) => (
                        <div className="kv" key={source}>
                          <span className="muted">{humanize(source)}</span>
                          {money(n)}
                        </div>
                      ))}
                  </div>
                </Panel>
                <Panel title="Run controls">
                  <div className="panel-body stack">
                    <div className="row">
                      <ActionButton
                        action={() =>
                          refresh(() =>
                            apiCall(
                              run.state === 'paused'
                                ? ENDPOINTS.resumeRun
                                : ENDPOINTS.pauseRun,
                              {
                                params: { id },
                                body: { reason: 'Operator control' },
                                headers,
                              },
                            ),
                          )
                        }
                      >
                        {run.state === 'paused' ? 'Resume' : 'Pause'}
                      </ActionButton>
                      <ActionButton
                        action={() =>
                          refresh(() =>
                            apiCall(ENDPOINTS.extendBudget, {
                              params: { id },
                              body: { addUsd: 5, addTurns: 4 },
                              headers,
                            }),
                          )
                        }
                      >
                        Extend +$5
                      </ActionButton>
                    </div>
                    <label className="field">
                      Re-dispatch to
                      <select
                        aria-label="Re-dispatch agent"
                        value={agent}
                        onChange={(e) => setAgent(e.target.value)}
                      >
                        <option value="">Choose another agent</option>
                        {org?.agents
                          .filter((a) => a.id !== run.agentId)
                          .map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <ActionButton
                      disabled={!agent}
                      action={() =>
                        refresh(async () => {
                          const result = await apiCall(
                            ENDPOINTS.redispatchRun,
                            {
                              params: { id },
                              body: { agentId: agent },
                              headers,
                            },
                          );
                          navigate(`/runs/${result.run.id}`);
                        })
                      }
                    >
                      Re-dispatch
                    </ActionButton>
                    <ActionButton
                      className="danger"
                      disabled={run.state === 'abandoned'}
                      action={() =>
                        refresh(() =>
                          apiCall(ENDPOINTS.abandonRun, {
                            params: { id },
                            body: { reason: 'Stopped by operator' },
                            headers,
                          }),
                        )
                      }
                    >
                      Abandon run
                    </ActionButton>
                  </div>
                </Panel>
                <Panel title="Claims & ownership">
                  <div className="panel-body">
                    <div className="kv">
                      <span className="muted">Dispatched by</span>
                      {names.person(run.dispatchedBy)}
                    </div>
                    {data.claims.map((c) => (
                      <p className="code-path space-top" key={c.id}>
                        {c.target}
                      </p>
                    ))}
                    <Link className="text-button space-top" to="/approvals">
                      View approvals →
                    </Link>
                  </div>
                </Panel>
              </div>
            </div>
            {data.changeSet && (
              <RunChangePreview
                changeSet={data.changeSet}
                tier={data.risk?.tier}
              />
            )}
          </>
        )}
      </RunTraceOverview>
    </>
  );
}
