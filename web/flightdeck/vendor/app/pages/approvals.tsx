import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ENDPOINTS, type ApprovalView } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { usePresenter } from '../presenter/presenter';
import { useData, useWorkspace, useRefresh, useNames } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Empty,
  ActionButton,
  Icon,
  shortId,
} from '../components/ui';

function PlanApprovalTitle({
  ticketId,
}: {
  ticketId: ApprovalView['run']['ticketId'];
}) {
  const ticket = useData(
    'ticket',
    (headers) =>
      apiCall(ENDPOINTS.getTicket, { params: { id: ticketId }, headers }),
    ticketId,
  );
  return (
    <>
      {ticket.data
        ? `${ticket.data.ticket.externalKey} · ${ticket.data.ticket.title}`
        : ticket.error
          ? 'Plan approval · ticket unavailable'
          : 'Loading plan approval…'}
    </>
  );
}

export function ApprovalCard({
  item,
  presenter,
}: {
  item: ApprovalView;
  presenter?: string;
}) {
  const { headers } = useWorkspace();
  const refresh = useRefresh();
  const names = useNames();
  const [note, setNote] = useState('');
  const a = item.approval;
  const tainted = item.run.taint.level !== 'clean';
  const decide = (decision: 'approve' | 'reject', killRun = false) =>
    refresh(() =>
      apiCall(ENDPOINTS.decideApproval, {
        params: { id: a.id },
        body: { decision, note, killRun },
        headers,
      }),
    );
  return (
    <article className="approval-card" data-presenter={presenter}>
      <div className="approval-title">
        <div className="row">
          <Badge
            tone={
              tainted ? 'red' : a.requiredApprovers === 2 ? 'amber' : 'purple'
            }
          >
            {a.requiredApprovers === 2 ? 'TWO-PERSON' : a.scope.toUpperCase()}
          </Badge>
          <Link className="mono small table-link" to={`/runs/${item.run.id}`}>
            {shortId(item.run.id)} →
          </Link>
        </div>
        <span className="muted small">{names.agent(item.run.agentId)}</span>
      </div>
      <h3>
        {a.scope === 'plan' ? (
          <PlanApprovalTitle ticketId={item.run.ticketId} />
        ) : item.action ? (
          `${item.action.kind} ${item.action.method ?? ''} ${item.action.kind === 'net.egress' ? destinationHost(item.action.target) : item.action.target}`
        ) : (
          a.reason
        )}
      </h3>
      {(a.scope === 'plan' || item.action) && (
        <p className="small muted">{a.reason}</p>
      )}
      {a.requiresSecurity && (
        <Badge tone="amber">Security required · two distinct approvers</Badge>
      )}
      <div className="approval-meta">
        <span>
          {a.approvals.length}/{a.requiredApprovers} approvals
        </span>
        <span>
          Requested by{' '}
          {a.requestedBy.type === 'agent'
            ? names.agent(a.requestedBy.id)
            : names.person(a.requestedBy.id)}
        </span>
        {a.approvals.map((v) => (
          <span key={v.personId}>{names.person(v.personId)} ✓</span>
        ))}
      </div>
      {tainted && (
        <div className="notice red space-top">
          <Icon name="alert" size={16} />
          Possible exfiltration. The run read untrusted input before this
          outbound action. Payload is redacted.
          {item.action && (
            <span>Destination: {destinationHost(item.action.target)}</span>
          )}
          {item.run.taint.sources.map((source, index) => (
            <span key={index}>
              Untrusted input: {source.kind} · {source.ref}
            </span>
          ))}
        </div>
      )}
      {!item.canDecide && (
        <div className="notice amber space-top">
          <Icon name="approvals" size={16} />
          {item.cannotDecideReason ?? 'You cannot decide this approval.'}
        </div>
      )}
      <div className="row between space-top">
        <label className="field">
          Decision note
          <input
            aria-label={`Decision note ${shortId(a.id)}`}
            placeholder="Optional audit note…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div className="approval-actions">
          <ActionButton
            disabled={!item.canDecide}
            className={tainted ? 'danger' : ''}
            action={() => decide('reject', tainted)}
          >
            {tainted ? 'Deny + kill run' : 'Reject'}
          </ActionButton>
          <ActionButton
            disabled={!item.canDecide}
            className="primary"
            action={() => decide('approve')}
          >
            {a.scope === 'plan' ? 'Approve plan' : 'Approve action'}
          </ActionButton>
        </div>
      </div>
    </article>
  );
}
function destinationHost(target: string) {
  try {
    return new URL(target.includes('://') ? target : `https://${target}`).host;
  } catch {
    return target;
  }
}
export function ApprovalsPage() {
  const presenter = usePresenter();
  const { team, demoIdentity } = useWorkspace();
  const [mine, setMine] = useState(false);
  const query = useData(
    'approvals',
    (h) =>
      apiCall(ENDPOINTS.listApprovals, {
        headers: h,
        query: { mine, status: 'pending', ...(team ? { team } : {}) },
      }),
    mine,
  );
  const injectionHold = query.data?.items.find(
    (item) =>
      item.action?.kind === 'net.egress' &&
      item.run.taint.level !== 'clean' &&
      destinationHost(item.action.target) === 'paste.example',
  );
  const items = [...(query.data?.items ?? [])];
  if (presenter.active)
    items.sort(
      (a, b) => Number(b === injectionHold) - Number(a === injectionHold),
    );
  return (
    <>
      <PageHeader
        title="Approvals"
        eyebrow="HUMAN JUDGMENT, WHERE IT MATTERS"
        description="Batched decisions with the context you need. No rubber stamps."
      >
        <Badge tone="amber">Separation of duties enforced</Badge>
      </PageHeader>
      {demoIdentity && (
        <div className="space-bottom">
          <Badge tone="amber">
            Demo identities: one operator can act as all personas
          </Badge>
        </div>
      )}
      <div className="toolbar">
        <div className="tabs">
          <button
            className={!mine ? 'selected' : ''}
            onClick={() => setMine(false)}
          >
            Team inbox
          </button>
          <button
            className={mine ? 'selected' : ''}
            onClick={() => setMine(true)}
          >
            Mine
          </button>
        </div>
        <span className="small muted">
          {query.data?.items.length ?? 0} pending · distinct reviewers required
        </span>
      </div>
      <QueryState query={query}>
        <Panel
          title="Pending decisions"
          meta="RECORDED IN THE LEDGER"
          presenter="approvals"
        >
          {items.map((item) => (
            <ApprovalCard
              key={item.approval.id}
              item={item}
              presenter={item === injectionHold ? 'injection-hold' : undefined}
            />
          ))}
          {query.data?.items.length === 0 && (
            <Empty
              title="You’re all caught up"
              text="New approval requests will appear here in real time."
            />
          )}
        </Panel>
      </QueryState>
    </>
  );
}
