import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useNames, MOCK_MODE } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Empty,
  ActionButton,
  Icon,
  download,
  num,
  MetricHint,
} from '../components/ui';
export function LedgerPage() {
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [selected, setSelected] = useState<number>();
  const [exportOpen, setExportOpen] = useState(false);
  const [from, setFrom] = useState('2026-10-09');
  const [to, setTo] = useState('2026-11-08');
  const { headers } = useWorkspace();
  const names = useNames();
  const actorName = (actor: { type: string; id: string }) =>
    actor.type === 'person'
      ? names.person(actor.id)
      : actor.type === 'agent'
        ? names.agent(actor.id)
        : actor.id;
  const entries = useData(
    'ledger',
    (h) => apiCall(ENDPOINTS.listLedger, { headers: h, query: { q: search } }),
    search,
  );
  const verify = useData('verify', (h) =>
    apiCall(ENDPOINTS.verifyLedger, { headers: h }),
  );
  const result = verify.data;
  const entry =
    entries.data?.items.find((e) => e.seq === selected) ??
    entries.data?.items[0];
  return (
    <>
      <PageHeader
        title="Ledger"
        eyebrow="EVERY RUN HAS A BLACK BOX"
        description="Search decisions, inspect provenance, and export an auditable evidence trail."
      >
        <ActionButton
          success="Verification complete"
          action={() => verify.refetch()}
        >
          Verify chain
        </ActionButton>
        <button className="primary" onClick={() => setExportOpen(!exportOpen)}>
          Export evidence <Icon name="arrow" size={14} />
        </button>
      </PageHeader>
      <QueryState query={verify}>
        {result && (
          <div
            className={`notice ${result.ok ? 'green' : 'red'} space-bottom`}
            role="status"
            data-presenter="ledger-verify"
          >
            <Icon name={result.ok ? 'approvals' : 'alert'} size={22} />
            <div>
              <strong>
                {result.ok
                  ? `✓ ${num(result.entries)} entries verified`
                  : `✕ Chain integrity failure at seq ${result.firstBadSeq ?? result.failure?.seq}`}
              </strong>
              <MetricHint
                label="Ledger verification"
                text="Recomputes every entry's hash, checks each link to the previous hash and verifies each Ed25519 signature, then compares the head with the signed checkpoint."
              />
              <p className="small">
                {result.pinned
                  ? result.pinMatched
                    ? 'pinned ✓ · '
                    : 'Fingerprint pin mismatch — verification failed · '
                  : 'not pinned · '}
                {result.publicKeyFingerprint &&
                  `Public key SHA-256 ${result.publicKeyFingerprint} · `}
                {result.checkpoint
                  ? `Last anchored #${result.checkpoint.seq} · `
                  : !MOCK_MODE
                    ? 'Not externally anchored · '
                    : ''}
                {result.ok
                  ? `Head ${result.headHash.slice(0, 12)}… · hash chain + Ed25519 signatures`
                  : `${result.failure?.kind} · stop trusting this chain until reconciled`}
                {MOCK_MODE
                  ? ' · illustrative mock result, not a cryptographic verification'
                  : ''}
              </p>
            </div>
          </div>
        )}
      </QueryState>
      {exportOpen && (
        <Panel
          title="Evidence export"
          className="space-bottom"
          meta="SOC 2 · CC8.1 / CC5.1 / CC6.1 / CC7.2"
        >
          <div className="panel-body form-grid">
            <label className="field">
              From
              <input
                aria-label="Export from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label className="field">
              To
              <input
                aria-label="Export to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <ActionButton
              disabled={!from || !to || from > to}
              success="Export downloaded"
              action={async () => {
                const result = await apiCall(ENDPOINTS.exportLedger, {
                  headers,
                  query: {
                    from: `${from}T00:00:00.000Z`,
                    to: `${to}T23:59:59.999Z`,
                    controls: 'CC8.1,CC5.1,CC6.1,CC7.2',
                  },
                });
                download(
                  'flightdeck-evidence.json',
                  JSON.stringify(result, null, 2),
                  'application/json',
                );
              }}
            >
              Download JSON
            </ActionButton>
          </div>
        </Panel>
      )}
      <div className="toolbar">
        <input
          aria-label="Search ledger"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search run, agent, path, person, type…"
        />
        <span className="small muted">
          Immutable · append-only · independently verifiable
        </span>
      </div>
      <QueryState query={entries}>
        <div className="ledger-layout">
          <Panel
            title="Event explorer"
            meta={`${entries.data?.items.length ?? 0} entries`}
          >
            {entries.data?.items.map((e) => (
              <button
                className={`ledger-row ${entry?.seq === e.seq ? 'selected' : ''}`}
                key={e.seq}
                onClick={() => setSelected(e.seq)}
              >
                <div className="row between">
                  <span className="mono small">{e.type}</span>
                  <span className="dim mono small">#{e.seq}</span>
                </div>
                <div className="row between space-top">
                  <span className="muted small">
                    {actorName(e.actor)} · {e.at.slice(11, 19)} · policy v
                    {e.policyVersion}
                  </span>
                  <Badge tone="green">signed</Badge>
                </div>
              </button>
            ))}
            {!entries.data?.items.length && (
              <Empty
                title="No matching events"
                text="Try a run ID, file path, or event type."
              />
            )}
          </Panel>
          <Panel
            title="Entry JSON"
            meta={entry ? `SEQ ${entry.seq}` : 'NO SELECTION'}
          >
            <div className="ledger-json">
              {entry ? (
                <>
                  <div className="row between space-bottom">
                    <Badge tone="purple">{entry.subject.type}</Badge>
                    <span className="small dim">Canonical JSON</span>
                  </div>
                  <p className="small">Actor: {actorName(entry.actor)}</p>
                  <pre
                    className="code-block"
                    tabIndex={0}
                    aria-label="Canonical JSON"
                  >
                    {JSON.stringify(entry, null, 2)}
                  </pre>
                  <div className="notice space-top small">
                    <Icon name="ledger" size={16} />
                    Previous hash links this entry to its predecessor. Any
                    mutation breaks the chain.
                  </div>
                </>
              ) : (
                <Empty
                  title="Select an entry"
                  text="Inspect its payload, hash, and signature here."
                />
              )}
            </div>
          </Panel>
        </div>
      </QueryState>
    </>
  );
}
