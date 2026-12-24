import { useState } from 'react';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace } from '../workspace';
import {
  ActionButton,
  Empty,
  PageHeader,
  Panel,
  QueryState,
  Stat,
  download,
  humanize,
  money,
  num,
} from '../components/ui';

const DAY = 86_400_000;
function monday(offsetWeeks: number) {
  const now = new Date();
  const day = (now.getUTCDay() + 6) % 7;
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      day * DAY -
      offsetWeeks * 7 * DAY,
  )
    .toISOString()
    .slice(0, 10);
}

export function DigestPage() {
  const { headers } = useWorkspace();
  const weeks = [0, 1, 2, 3].map(monday);
  const [weekStart, setWeekStart] = useState(weeks[0]!);
  const [sent, setSent] = useState<string | null>(null);
  const digest = useData(
    'developer-digest',
    (h) =>
      apiCall(ENDPOINTS.getDeveloperDigest, {
        headers: h,
        query: { weekStart },
      }),
    weekStart,
  );
  const d = digest.data;
  return (
    <div className="stack">
      <PageHeader
        title="Weekly digest"
        eyebrow="DEVELOPER · WEEKLY"
        description="Your week with agents: runs, merges, holds, waste and cost."
      >
        <label className="field">
          Week
          <select
            aria-label="Week"
            value={weekStart}
            onChange={(e) => {
              setWeekStart(e.target.value);
              setSent(null);
            }}
          >
            {weeks.map((w) => (
              <option key={w} value={w}>
                Week of {w}
              </option>
            ))}
          </select>
        </label>
      </PageHeader>
      <QueryState query={digest}>
        {d && (
          <>
            <div className="stats">
              <Stat
                label="Runs started"
                value={d.runs.started}
                detail={`${d.runs.active} still active`}
                hint="Runs you dispatched with a creation time inside the selected UTC week (Monday to Sunday)."
              />
              <Stat
                label="Merged"
                value={d.runs.merged}
                detail={`${d.runs.bounced} bounced · ${d.runs.abandoned} abandoned`}
                tone={d.runs.merged ? 'green' : undefined}
                hint="Change sets from your runs whose merge time falls inside the selected week."
              />
              <Stat
                label="Holds"
                value={d.holds.count}
                detail={
                  d.holds.topRules[0]
                    ? `Top rule ${d.holds.topRules[0].ruleId}`
                    : 'No policy holds'
                }
                hint="Approvals requested, gate blocks, pauses and bounces raised on your runs during the week."
              />
              <Stat
                label="Cost"
                value={money(d.cost.totalUsd)}
                detail={`${money(d.cost.prevWeekUsd)} the week before${d.cost.perMergeUsd !== undefined ? ` · ${money(d.cost.perMergeUsd)} per merge` : ''}`}
                hint="Sum of cost events on your runs recorded during the week; per merge divides by merges in the week."
              />
              <Stat
                label="Waste"
                value={d.waste.available ? money(d.waste.wastedUsd) : '—'}
                detail={
                  d.waste.available
                    ? `${num(d.waste.wastedTokens)} tokens · ${d.waste.findings} findings`
                    : 'Waste findings not available'
                }
                hint="Tokens and dollars attributed to waste findings (loops, repeated reads, oversized context…) on your runs."
              />
            </div>
            <div className="grid-2">
              <Panel title="Highlights">
                <ul className="dev-list" aria-label="Highlights">
                  {d.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </Panel>
              <Panel
                title="Merged this week"
                meta={`${d.merges.length} changes`}
              >
                {d.merges.length ? (
                  <ul className="dev-list" aria-label="Merged this week">
                    {d.merges.map((m) => (
                      <li key={m.changeSetId}>
                        {m.prUrl ? <a href={m.prUrl}>{m.title}</a> : m.title}{' '}
                        <span className="muted small">
                          {m.mergedAt.slice(0, 10)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No merges" text="Nothing landed this week." />
                )}
                {Object.keys(d.holds.byKind).length > 0 && (
                  <p className="muted small space-top">
                    Holds:{' '}
                    {Object.entries(d.holds.byKind)
                      .map(([k, v]) => `${humanize(k)} ${v}`)
                      .join(' · ')}
                  </p>
                )}
              </Panel>
            </div>
            <Panel
              title="Markdown"
              meta="Paste into a standup note, or send to Slack"
            >
              <div className="row between">
                <div className="toolbar">
                  <button
                    className="secondary"
                    onClick={() =>
                      download(
                        `digest-${d.weekStart}.md`,
                        d.markdown,
                        'text/markdown',
                      )
                    }
                  >
                    Download .md
                  </button>
                  <ActionButton
                    className="primary"
                    success="Queued (Slack stub, not delivered)"
                    action={async () => {
                      const res = await apiCall(ENDPOINTS.sendDeveloperDigest, {
                        headers,
                        body: { sink: 'slack', weekStart },
                      });
                      setSent(`Preview queued for ${res.channel}`);
                    }}
                  >
                    Send to Slack
                  </ActionButton>
                </div>
                {sent && (
                  <span role="status" className="muted small">
                    {sent}
                  </span>
                )}
              </div>
              <pre
                className="dev-markdown"
                aria-label="Digest markdown"
                tabIndex={0}
              >
                {d.markdown}
              </pre>
            </Panel>
          </>
        )}
      </QueryState>
    </div>
  );
}
