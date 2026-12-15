import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ENDPOINTS,
  parsePolicyYaml,
  type PolicyBundle,
  type PolicySimulationResult,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useRefresh } from '../workspace';
import { usePersona } from '../persona';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  ActionButton,
  Empty,
  Icon,
  num,
  MetricHint,
} from '../components/ui';
function Editor({ active }: { active: PolicyBundle }) {
  const { headers } = useWorkspace();
  const { persona } = usePersona();
  const refresh = useRefresh();
  const [yaml, setYaml] = useState(active.yaml);
  const [draft, setDraft] = useState<PolicyBundle>();
  const [simulation, setSimulation] = useState<PolicySimulationResult>();
  const [validated, setValidated] = useState(false);
  function validate() {
    parsePolicyYaml(yaml);
    setValidated(true);
  }
  return (
    <div className="grid-2">
      <Panel title="Policy bundle" meta={`ACTIVE v${active.version}`}>
        <div className="panel-body row between">
          <span className="mono small muted">policy.yaml</span>
          <Badge tone={validated ? 'green' : ''}>
            {validated ? 'Valid schema' : 'Draft workspace'}
          </Badge>
        </div>
        <textarea
          spellCheck={false}
          aria-label="Policy YAML"
          className="code-editor"
          value={yaml}
          onChange={(e) => {
            setYaml(e.target.value);
            setDraft(undefined);
            setSimulation(undefined);
            setValidated(false);
          }}
        />
        <div className="review-bar">
          <ActionButton success="Schema valid" action={async () => validate()}>
            Validate
          </ActionButton>
          <ActionButton
            success="Draft saved"
            action={async () => {
              validate();
              const result = await apiCall(ENDPOINTS.savePolicyDraft, {
                body: { yaml },
                headers,
              });
              if (result.errors?.length)
                throw new Error(result.errors.map((e) => e.message).join('; '));
              setDraft(result.bundle);
            }}
          >
            Save draft
          </ActionButton>
        </div>
      </Panel>
      <div className="stack">
        <Panel title="Replay before you activate" meta="LAST 14 DAYS">
          <div className="panel-body">
            <p className="muted small space-bottom">
              Evaluate the draft against historical actions. No production
              behavior changes during a simulation.
            </p>
            <ActionButton
              className="primary"
              success="Replay complete"
              action={async () => {
                validate();
                setSimulation(
                  await apiCall(ENDPOINTS.simulatePolicy, {
                    body: { yaml, days: 14 },
                    headers,
                  }),
                );
              }}
            >
              Simulate policy <Icon name="arrow" size={14} />
            </ActionButton>
            {simulation ? (
              <>
                <p className="muted small space-top">
                  Replay totals
                  <MetricHint
                    label="Replay totals"
                    text="Each historical action from the last 14 days is re-evaluated under the draft; counts compare its new effect with the recorded one."
                  />
                </p>
                <div className="grid-3">
                  {[
                    ['Newly blocked', simulation.totals.newlyBlocked],
                    ['Approval-gated', simulation.totals.newlyApprovalGated],
                    ['Newly allowed', simulation.totals.newlyAllowed],
                  ].map(([label, n]) => (
                    <div key={label}>
                      <div className="muted small">{label}</div>
                      <div className="fleet-number">{n}</div>
                    </div>
                  ))}
                </div>
                <p className="muted small space-top">
                  {num(simulation.totals.unchanged)} actions unchanged ·
                  baseline v{simulation.baseVersion}
                </p>
                {simulation.changes.map((c) => (
                  <div className="notice space-top" key={c.ledgerSeq}>
                    <Badge tone="red">{c.after.effect}</Badge>
                    <span className="small">{c.target}</span>
                    <Link
                      className="text-button small"
                      to={`/ledger?q=${c.ledgerSeq}`}
                    >
                      #{c.ledgerSeq} →
                    </Link>
                  </div>
                ))}
              </>
            ) : (
              <Empty
                title="A dry run, not a leap of faith"
                text="Simulate your changes to see what would be blocked or held."
              />
            )}
          </div>
        </Panel>
        <Panel title="Activation">
          <div className="panel-body stack">
            <div className="notice amber">
              <Icon name="approvals" size={17} />
              Activation requires the Security persona. Every version is
              recorded in the ledger.
            </div>
            <ActionButton
              disabled={!draft || !simulation || persona !== 'sam_security'}
              success="Policy activation requested"
              action={() =>
                refresh(() =>
                  apiCall(ENDPOINTS.activatePolicy, {
                    body: { bundleId: draft!.id },
                    headers,
                  }),
                )
              }
            >
              Activate v{draft?.version ?? active.version + 1}
            </ActionButton>
            <p className="muted small">
              {persona !== 'sam_security'
                ? 'Switch to Sam (Security) to activate.'
                : 'Save a draft and simulate it before activating.'}
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
export function PolicyPage() {
  const query = useData('policy', (h) =>
    apiCall(ENDPOINTS.getPolicy, { headers: h }),
  );
  return (
    <>
      <PageHeader
        title="Policy"
        eyebrow="GUARDRAILS, AS CODE"
        description="One versioned policy across every agent vendor. Default deny where it matters."
      >
        <Badge tone="green">v{query.data?.active.version ?? '—'} active</Badge>
      </PageHeader>
      <QueryState query={query}>
        {query.data && (
          <Editor key={query.data.active.id} active={query.data.active} />
        )}
      </QueryState>
    </>
  );
}
