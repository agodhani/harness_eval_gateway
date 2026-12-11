import { useState, type ReactNode, type ComponentProps } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ENDPOINTS,
  type RunTraceResponse,
  type TelemetrySpan,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData } from '../workspace';
import { Empty, Panel, QueryState, money, num } from '../components/ui';
import { RunTraceChart } from './run-trace-chart';
import './run-trace.css';

export function RunTraceTabs({ runId }: { runId: string }) {
  const [params, setParams] = useSearchParams();
  const current = params.get('tab') === 'trace' ? 'trace' : 'overview';
  function select(tab: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (tab === 'trace') next.set('tab', tab);
      else next.delete('tab');
      return next;
    });
  }
  return (
    <>
      <div className="tabs space-bottom" role="tablist" aria-label="Run views">
        {(['overview', 'trace'] as const).map((tab) => (
          <button
            key={tab}
            id={`run-tab-${tab}`}
            role="tab"
            aria-selected={current === tab}
            aria-controls={`run-panel-${tab}`}
            tabIndex={current === tab ? 0 : -1}
            className={current === tab ? 'selected' : ''}
            onClick={() => select(tab)}
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return;
              event.preventDefault();
              const next =
                event.key === 'Home'
                  ? 'overview'
                  : event.key === 'End'
                    ? 'trace'
                    : tab === 'trace'
                      ? 'overview'
                      : 'trace';
              select(next);
              document.getElementById(`run-tab-${next}`)?.focus();
            }}
          >
            {tab === 'trace' ? 'Trace' : 'Overview'}
          </button>
        ))}
      </div>
      <div
        id="run-panel-trace"
        role="tabpanel"
        aria-labelledby="run-tab-trace"
        hidden={current !== 'trace'}
      >
        {current === 'trace' && <RunTrace runId={runId} />}
      </div>
    </>
  );
}

export function RunTraceOverview({
  children,
  query,
}: {
  children: ReactNode;
  query: ComponentProps<typeof QueryState>['query'];
}) {
  const [params] = useSearchParams();
  const active = params.get('tab') !== 'trace';
  return (
    <div
      id="run-panel-overview"
      role="tabpanel"
      aria-labelledby="run-tab-overview"
      hidden={!active}
    >
      {active && <QueryState query={query}>{children}</QueryState>}
    </div>
  );
}

export function RunTrace({ runId }: { runId: string }) {
  const query = useData(
    'run-trace',
    (headers) =>
      apiCall(ENDPOINTS.getRunTrace, { params: { id: runId }, headers }),
    runId,
  );
  return (
    <QueryState query={query}>
      {query.data && <RunTraceView trace={query.data} />}
    </QueryState>
  );
}

function spanLabel(span: TelemetrySpan): string {
  switch (span.kind) {
    case 'turn':
      return `Turn ${span.index + 1}`;
    case 'model_call':
      return `Model · ${span.model}`;
    case 'tool_call':
      return `Tool · ${span.name} · ${span.ok ? 'OK' : 'Error'}`;
    case 'compaction':
      return '◆ Compaction';
  }
}
function spanDetails(span: TelemetrySpan): string {
  const time = `${num(span.durationMs)} ms`;
  switch (span.kind) {
    case 'turn':
      return `${time} · Context ${num(span.contextTokens)} tokens`;
    case 'model_call':
      return `${span.vendor} · ${span.model} · ${num(span.tokensIn)} in / ${num(span.tokensOut)} out · ${num(span.tokensCached)} cached · Context ${num(span.contextTokens)} · Latency ${num(span.latencyMs)} ms · ${money(span.costUsd)} · Stop: ${span.stopReason} · ${span.retries} retries${span.error ? ` · ${span.error}` : ''}`;
    case 'tool_call':
      return `${time} · ${span.name} · ${span.ok ? 'OK' : `Error: ${span.errorCode ?? 'unknown'}`} · ${num(span.bytesIn)} bytes in / ${num(span.bytesOut)} bytes out`;
    case 'compaction':
      return `${time} · ${num(span.tokensBefore)} → ${num(span.tokensAfter)} tokens · ${span.strategy} · ${span.trigger} · Dropped: ${span.droppedItems.map((item) => `${item.count} ${item.kind} (${num(item.tokens)} tokens)`).join(', ') || 'none'} · ${span.summary}`;
  }
}

export function RunTraceView({ trace }: { trace: RunTraceResponse }) {
  const { summary: s, spans } = trace;
  if (!spans.length)
    return (
      <Empty
        title="No trace spans yet"
        text="Telemetry will appear here when this run reports spans."
      />
    );
  const stats = [
    ['Turns', num(s.turns)],
    ['Model calls', num(s.modelCalls)],
    ['Tokens in / out', `${num(s.tokensIn)} / ${num(s.tokensOut)}`],
    ['Cache hit', `${s.cacheHitPct.toFixed(1)}%`],
    ['Compactions', num(s.compactions)],
    ['Tokens compacted', num(s.tokensCompacted)],
    ['Tool calls / errors', `${num(s.toolCalls)} / ${num(s.toolErrors)}`],
    ['Retries', num(s.retries)],
    ['Peak context', num(s.peakContextTokens)],
    ['Total cost', money(s.costUsd)],
  ];
  return (
    <div className="run-trace stack">
      <dl className="trace-stats" aria-label="Run telemetry summary">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <TraceWaterfall spans={spans} />
      <RunTraceChart spans={spans} />
      <Panel title="Trace spans">
        <details className="panel-body">
          <summary>Show accessible span table ({spans.length} spans)</summary>
          <div
            className="trace-scroll"
            tabIndex={0}
            role="region"
            aria-label="Trace spans table scroll area"
          >
            <table aria-label="Trace spans">
              <thead>
                <tr>
                  <th scope="col">Span</th>
                  <th scope="col">Started (UTC)</th>
                  <th scope="col">Duration</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {spans.map((span) => (
                  <tr key={span.id}>
                    <th scope="row">{spanLabel(span)}</th>
                    <td>{span.startedAt}</td>
                    <td>{num(span.durationMs)} ms</td>
                    <td>{spanDetails(span)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
    </div>
  );
}

function TraceWaterfall({ spans }: { spans: TelemetrySpan[] }) {
  const [selected, setSelected] = useState<TelemetrySpan | null>(null);
  const start = Math.min(...spans.map((span) => Date.parse(span.startedAt)));
  const end = Math.max(...spans.map((span) => Date.parse(span.endedAt)));
  const duration = Math.max(1, end - start);
  const turns = spans
    .filter((span) => span.kind === 'turn')
    .sort((a, b) => a.index - b.index);
  const groups = turns.map((turn) => ({
    label: spanLabel(turn),
    spans: spans.filter(
      (span) =>
        span.id === turn.id ||
        span.parentId === turn.id ||
        (span.kind !== 'turn' &&
          span.turnIndex !== undefined &&
          span.turnIndex === turn.index),
    ),
  }));
  const grouped = new Set(
    groups.flatMap((group) => group.spans.map((span) => span.id)),
  );
  const ungrouped = spans.filter((span) => !grouped.has(span.id));
  if (ungrouped.length)
    groups.push({ label: 'Unlinked spans', spans: ungrouped });
  return (
    <Panel
      title="Trace waterfall"
      meta={`${turns.length} turns · shared elapsed-time axis`}
    >
      <div className="panel-body">
        <ul className="trace-legend" aria-label="Span kind legend">
          {[
            ['turn', '▰ Turn'],
            ['model_call', '● Model call'],
            ['tool_call', '■ Tool call'],
            ['compaction', '◆ Compaction'],
          ].map(([kind, label]) => (
            <li key={kind} className={`trace-kind-${kind}`}>
              {label}
            </li>
          ))}
        </ul>
        <p className="small muted">
          Select any span for details. Times are elapsed from the first span.
          Short spans have an 8px minimum display width; details show exact
          timing.
        </p>
        {end === start && (
          <p className="notice">
            All spans share one timestamp; elapsed durations are zero. Use the
            tables and event-sequence chart to inspect this trace.
          </p>
        )}
        <div
          className="trace-waterfall"
          role="region"
          aria-label="Trace waterfall"
          tabIndex={0}
        >
          <div className="trace-axis">
            <span>Turn</span>
            <div>
              <span>0 s</span>
              <span>{(duration / 2000).toFixed(1)} s</span>
              <span>{(duration / 1000).toFixed(1)} s</span>
            </div>
          </div>
          {groups.map((group, index) => (
            <div className="trace-turn" key={index}>
              <strong>{group.label}</strong>
              <div className="trace-track">
                {group.spans.map((span) => {
                  const left = Math.min(
                    99.5,
                    Math.max(
                      0,
                      (100 * (Date.parse(span.startedAt) - start)) / duration,
                    ),
                  );
                  const width = Math.min(
                    100 - left,
                    Math.max(
                      0.5,
                      (100 *
                        (Date.parse(span.endedAt) -
                          Date.parse(span.startedAt))) /
                        duration,
                    ),
                  );
                  return (
                    <button
                      key={span.id}
                      className={`trace-bar trace-kind-${span.kind}`}
                      style={{
                        left: `min(${left}%, calc(100% - 8px))`,
                        width: `${width}%`,
                        top:
                          span.kind === 'turn'
                            ? 0
                            : span.kind === 'model_call'
                              ? 27
                              : span.kind === 'tool_call'
                                ? 54
                                : 81,
                      }}
                      aria-label={`${group.label}: ${spanLabel(span)}`}
                      aria-pressed={selected?.id === span.id}
                      title={`${spanLabel(span)}: ${spanDetails(span)}`}
                      onClick={() => setSelected(span)}
                    >
                      <span>
                        {span.kind === 'compaction'
                          ? '◆'
                          : span.kind === 'model_call'
                            ? '●'
                            : span.kind === 'tool_call'
                              ? '■'
                              : '▰'}{' '}
                        {spanLabel(span)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="trace-selection" aria-live="polite">
          {selected ? (
            <>
              <h3>{spanLabel(selected)}</h3>
              <p>{spanDetails(selected)}</p>
              <p className="small muted">
                {selected.startedAt} → {selected.endedAt}
              </p>
            </>
          ) : (
            <p>
              No span selected. Use Tab then Enter, or click a bar, to inspect
              it.
            </p>
          )}
        </div>
      </div>
    </Panel>
  );
}
