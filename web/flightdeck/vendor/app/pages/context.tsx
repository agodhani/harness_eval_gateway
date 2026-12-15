import { useState } from 'react';
import {
  ENDPOINTS,
  type ContextExportFormat,
  type ExportContextResponse,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace, useRefresh, useNames } from '../workspace';
import {
  PageHeader,
  Panel,
  Badge,
  QueryState,
  Empty,
  ActionButton,
  Icon,
  download,
} from '../components/ui';
export function ContextPage() {
  const { headers } = useWorkspace();
  const refresh = useRefresh();
  const names = useNames();
  const [format, setFormat] = useState<ContextExportFormat>('agents_md');
  const [exported, setExported] = useState<ExportContextResponse>();
  const query = useData('context', (h) =>
    apiCall(ENDPOINTS.listContextRules, { headers: h }),
  );
  const rules = query.data?.items.filter((r) => r.status === 'active') ?? [];
  const proposals =
    query.data?.items.filter((r) => r.status === 'proposed') ?? [];
  return (
    <>
      <PageHeader
        title="Context"
        eyebrow="TEACH THE FLEET, ONCE"
        description="Turn review feedback into shared context for every agent vendor."
      >
        <Badge tone="green">{rules.length} active rules</Badge>
      </PageHeader>
      <QueryState query={query}>
        <div className="detail-grid">
          <Panel
            title="Active rules"
            meta="VERSIONED · SCOPED · OWNED"
            hint="“Runs used this” counts runs whose context bundle included the rule."
          >
            {rules.map((r) => (
              <article className="rule-card" key={r.id}>
                <div className="row between">
                  <span className="rule-scope">{r.scopeGlobs.join(' · ')}</span>
                  <Badge>v{r.version}</Badge>
                </div>
                <p className="rule-body">{r.body}</p>
                <div className="rule-meta">
                  <span>Owner · {names.person(r.ownerId)}</span>
                  <span>{r.usageCount} runs used this</span>
                  <span className={r.lastReviewedAt ? 'success' : 'warning'}>
                    {r.lastReviewedAt ? 'Reviewed · fresh' : 'Needs review'}
                  </span>
                </div>
              </article>
            ))}
            {!rules.length && (
              <Empty
                title="No active rules"
                text="Accept a proposal to start building shared context."
              />
            )}
          </Panel>
          <div className="stack">
            <Panel
              title="Proposals inbox"
              meta={<Badge tone="amber">{proposals.length}</Badge>}
            >
              {proposals.map((r) => (
                <article
                  className="rule-card"
                  key={r.id}
                  data-presenter={r === proposals[0] ? 'proposals' : undefined}
                >
                  <Badge tone="amber">Review pattern</Badge>
                  <h3 className="space-top">
                    3 rejections → one shared lesson
                  </h3>
                  <p className="rule-body">{r.body}</p>
                  <span className="rule-scope">{r.scopeGlobs.join(', ')}</span>
                  <p className="muted small space-top">
                    {r.evidenceRefs.length} evidence references · proposed by{' '}
                    {names.person(r.ownerId)}
                  </p>
                  <div className="approval-actions">
                    <ActionButton
                      action={() =>
                        refresh(() =>
                          apiCall(ENDPOINTS.rejectProposal, {
                            params: { id: r.id },
                            headers,
                          }),
                        )
                      }
                    >
                      Reject
                    </ActionButton>
                    <ActionButton
                      className="primary"
                      success="Rule accepted"
                      action={() =>
                        refresh(() =>
                          apiCall(ENDPOINTS.acceptProposal, {
                            params: { id: r.id },
                            body: {},
                            headers,
                          }),
                        )
                      }
                    >
                      Accept rule
                    </ActionButton>
                  </div>
                </article>
              ))}
              {!proposals.length && (
                <Empty
                  title="No pending proposals"
                  text="Repeated review patterns become proposed rules, never silent policy changes."
                />
              )}
            </Panel>
            <Panel title="Export agent context">
              <div className="panel-body stack">
                <p className="muted small">
                  Same rules. Every vendor. Preview the diff before adding it to
                  a repository.
                </p>
                <label className="field">
                  Target format
                  <select
                    aria-label="Context export format"
                    value={format}
                    onChange={(e) =>
                      setFormat(e.target.value as ContextExportFormat)
                    }
                  >
                    <option value="agents_md">AGENTS.md</option>
                    <option value="claude_md">CLAUDE.md</option>
                    <option value="cursor_rules">.cursor/rules</option>
                  </select>
                </label>
                <ActionButton
                  success="Preview ready"
                  action={async () =>
                    setExported(
                      await apiCall(ENDPOINTS.exportContext, {
                        headers,
                        query: { format },
                      }),
                    )
                  }
                >
                  Preview export <Icon name="arrow" size={14} />
                </ActionButton>
              </div>
            </Panel>
          </div>
        </div>
      </QueryState>
      {exported && (
        <Panel
          title={`Export preview · ${exported.filename}`}
          className="space-top"
          meta={
            <button
              onClick={() => download(exported.filename, exported.content)}
            >
              Download
            </button>
          }
        >
          <div className="panel-body">
            <pre className="code-block success">
              {exported.diff ?? exported.content}
            </pre>
          </div>
        </Panel>
      )}
      <div className="notice space-top">
        <Icon name="context" size={18} />
        <span>
          Human-approved context is included in the next run’s get_run_context
          response. Learning is explicit, never autonomous drift.
        </span>
      </div>
    </>
  );
}
