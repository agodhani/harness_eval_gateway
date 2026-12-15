import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ENDPOINTS, type EvidenceItem } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useRefresh, useNames } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  ActionButton,
  Icon,
  money,
  humanize,
} from '../components/ui';
import { DiffPreview } from '../components/diff-preview';
export function evidenceLabel(item: EvidenceItem) {
  return item.verified && (item.source === 'ledger' || item.source === 'ci')
    ? 'Verified'
    : 'Agent-reported';
}
export function LandingCardPage() {
  const { id = '' } = useParams();
  const { headers, org } = useWorkspace();
  const refresh = useRefresh();
  const names = useNames();
  const [note, setNote] = useState('');
  const query = useData(
    'landing-card',
    (h) => apiCall(ENDPOINTS.getLandingCard, { params: { id }, headers: h }),
    id,
  );
  const d = query.data;
  const planApprover = org?.people.find(
    (person) => person.id === d?.runFacts.planApprovedBy,
  );
  return (
    <>
      <PageHeader
        title="Landing card"
        eyebrow="REVIEW WITH EVIDENCE"
        description={
          d
            ? `${d.changeSet.prNumber == null ? 'Simulated change' : `PR #${d.changeSet.prNumber}`} · ${d.changeSet.title}`
            : 'Loading change…'
        }
      >
        <Link className="button" to="/arrivals">
          ← Arrivals
        </Link>
        {d && (
          <Badge tone="amber">
            {d.risk.tier.replace('_', ' ')} · {d.risk.score}
          </Badge>
        )}
      </PageHeader>
      <QueryState query={query}>
        {d && (
          <>
            <div className="notice purple space-bottom">
              <Icon name="approvals" />
              <span>
                Evidence verified independently where marked. Agent claims never
                count as ledger proof.
              </span>
            </div>
            <div className="detail-grid">
              <div className="stack">
                <Panel
                  title="Intent & acceptance criteria"
                  meta={d.ticket?.externalKey}
                >
                  <div className="panel-body">
                    <p className="space-bottom">
                      {d.ticket?.body ?? d.changeSet.title}
                    </p>
                    {d.ticket?.acceptanceCriteria.map((ac) => (
                      <div className="check-row" key={ac}>
                        <Icon name="check" size={16} />
                        {ac}
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="Evidence" meta="PROVENANCE, NOT PROMISES">
                  <div className="panel-body">
                    <Badge tone={d.gate.lane === 'bounced' ? 'red' : 'green'}>
                      {humanize(d.gate.lane)}
                    </Badge>
                    {d.gate.reasons.map((reason) => (
                      <p key={reason} className="warning small">
                        {reason}
                      </p>
                    ))}
                    {d.gate.missing.map((kind) => (
                      <div key={kind} className="check-row warning">
                        Missing evidence: {humanize(kind)}
                      </div>
                    ))}
                    {d.evidence.items.map((e, i) => (
                      <div className="check-row" key={i}>
                        <span
                          className={
                            evidenceLabel(e) === 'Verified'
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {evidenceLabel(e) === 'Verified' ? '✓' : '~'}
                        </span>
                        <div style={{ flex: 1 }}>
                          <strong className="small">{humanize(e.kind)}</strong>
                          <p className="muted small">
                            {e.kind === 'preview_url' ? (
                              <Link className="text-button" to={e.value}>
                                Open offline preview →
                              </Link>
                            ) : (
                              e.value
                            )}
                          </p>
                          {e.ledgerSeq && (
                            <Link
                              className="dim small"
                              to={`/ledger?q=${e.ledgerSeq}`}
                            >
                              Ledger #{e.ledgerSeq} →
                            </Link>
                          )}
                        </div>
                        <Badge
                          tone={
                            evidenceLabel(e) === 'Verified' ? 'green' : 'amber'
                          }
                        >
                          {evidenceLabel(e)}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="Changes" meta="SEEDED HUNKS · RISK-RANKED">
                  <DiffPreview
                    files={d.changeSet.files}
                    tier={d.risk.tier}
                    evidence={d.evidence.items}
                    whereToLook={d.whereToLook}
                  />
                </Panel>
                <Panel
                  title="Where to look"
                  meta={`${d.changeSet.files.length} FILES`}
                >
                  {d.whereToLook.map((w) => (
                    <div className="panel-body" key={w.path}>
                      <p className="code-path">
                        {w.path} {w.lines && `L${w.lines}`}
                      </p>
                      <p className="small muted">{w.why}</p>
                    </div>
                  ))}
                </Panel>
                <Panel title="Your review">
                  <div className="panel-body">
                    <label className="field">
                      Review comment
                      <textarea
                        aria-label="Review comment"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Explain a requested change or leave an audit note…"
                        rows={3}
                      />
                    </label>
                  </div>
                  <div className="review-bar">
                    {(
                      ['rejected', 'changes_requested', 'approved'] as const
                    ).map((outcome) => (
                      <ActionButton
                        key={outcome}
                        className={outcome === 'approved' ? 'primary' : ''}
                        success="Review recorded"
                        action={() =>
                          refresh(() =>
                            apiCall(ENDPOINTS.reviewChangeSet, {
                              params: { id },
                              body: {
                                outcome,
                                comments: note ? [{ body: note }] : [],
                              },
                              headers,
                            }),
                          )
                        }
                      >
                        {outcome === 'approved'
                          ? 'Approve'
                          : outcome === 'rejected'
                            ? 'Reject'
                            : 'Request changes'}
                      </ActionButton>
                    ))}
                  </div>
                </Panel>
              </div>
              <div className="stack">
                <Panel
                  title="Risk breakdown"
                  hint="Sum of weighted risk factors (paths, size, ownership, taint), capped at 100; the score maps to tier T0–T4."
                >
                  <div className="panel-body">
                    <div className="chart-summary">
                      <strong>
                        {d.risk.score}
                        <span className="dim small"> / 100</span>
                      </strong>
                      <Badge tone="amber">{d.risk.tier.split('_')[0]}</Badge>
                    </div>
                    {d.risk.factors.map((f) => (
                      <div className="kv" key={f.key}>
                        <span className="muted">{f.detail}</span>
                        <strong>+{f.weight}</strong>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel
                  title="Run facts"
                  hint="From the run ledger: total metered cost, gateway actions, and policy denials."
                >
                  <div className="panel-body">
                    {[
                      ['Total cost', money(d.runFacts.costUsd)],
                      ['Actions', d.runFacts.actions],
                      ['Denials', d.runFacts.denials],
                      ['Dispatcher', names.person(d.runFacts.dispatcherId)],
                      ...(planApprover
                        ? [['Plan approved', names.person(planApprover.id)]]
                        : []),
                    ].map(([k, v]) => (
                      <div className="kv" key={k}>
                        <span className="muted">{k}</span>
                        <span>{v}</span>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="Context used">
                  <div className="panel-body">
                    {d.contextRulesUsed.map((r) => (
                      <div key={r.id}>
                        <Badge>v{r.version}</Badge>
                        <p className="small muted space-top">{r.body}</p>
                      </div>
                    ))}
                  </div>
                </Panel>
                <Panel title="Review routing">
                  <div className="panel-body">
                    {d.assignments.map((a) => (
                      <div className="kv" key={a.id}>
                        <span>{names.person(a.reviewerId)}</span>
                        <span className="muted">{a.estMinutes} min</span>
                      </div>
                    ))}
                    <p className="pill-note space-top">
                      High-risk changes require independent reviewers. The
                      server is the final authority.
                    </p>
                  </div>
                </Panel>
              </div>
            </div>
          </>
        )}
      </QueryState>
    </>
  );
}
