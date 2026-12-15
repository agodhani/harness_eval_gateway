import type { TelemetrySpan } from '@flightdeck/contracts';
import { Panel, money, num } from '../components/ui';

export function tracePoints(spans: TelemetrySpan[]) {
  let tokensIn = 0,
    tokensOut = 0,
    cost = 0,
    context = 0;
  return spans
    .filter((span) => span.kind !== 'tool_call')
    .flatMap<{ span: TelemetrySpan; at: number; before: boolean }>((span) =>
      span.kind === 'compaction'
        ? [
            { span, at: Date.parse(span.startedAt), before: true },
            { span, at: Date.parse(span.endedAt), before: false },
          ]
        : [
            {
              span,
              at: Date.parse(
                span.kind === 'turn' ? span.startedAt : span.endedAt,
              ),
              before: false,
            },
          ],
    )
    .sort(
      (a, b) =>
        a.at - b.at ||
        (a.span.turnIndex ?? (a.span.kind === 'turn' ? a.span.index : 0)) -
          (b.span.turnIndex ?? (b.span.kind === 'turn' ? b.span.index : 0)) ||
        (a.span.kind === 'turn'
          ? 0
          : a.before
            ? 2
            : a.span.kind === 'compaction'
              ? 3
              : 1) -
          (b.span.kind === 'turn'
            ? 0
            : b.before
              ? 2
              : b.span.kind === 'compaction'
                ? 3
                : 1) ||
        a.span.id.localeCompare(b.span.id),
    )
    .map(({ span, at, before }) => {
      if (span.kind === 'turn') context = span.contextTokens;
      if (span.kind === 'model_call') {
        tokensIn += span.tokensIn;
        tokensOut += span.tokensOut;
        cost += span.costUsd;
        context = span.contextTokens;
      }
      if (span.kind === 'compaction')
        context = before ? span.tokensBefore : span.tokensAfter;
      return {
        id: before ? `${span.id}-before` : span.id,
        at,
        turn:
          span.kind === 'turn'
            ? span.index + 1
            : span.turnIndex === undefined
              ? '—'
              : span.turnIndex + 1,
        event: before ? 'compaction_before' : span.kind,
        tokensIn,
        tokensOut,
        cost,
        context,
      };
    });
}

export function RunTraceChart({ spans }: { spans: TelemetrySpan[] }) {
  const points = tracePoints(spans);
  const start = Math.min(...spans.map((span) => Date.parse(span.startedAt)));
  const duration = Math.max(
    1,
    Math.max(...spans.map((span) => Date.parse(span.endedAt))) - start,
  );
  const maxTokens = Math.max(
    1,
    ...points.flatMap((p) => [p.tokensIn, p.tokensOut]),
  );
  const maxContext = Math.max(1, ...points.map((p) => p.context));
  const contextY = (value: number) => 445 - (100 * value) / maxContext;
  const maxCost = Math.max(0.01, ...points.map((p) => p.cost));
  const x = (at: number) => 85 + (600 * (at - start)) / duration;
  const simultaneous = spans.every(
    (span) =>
      Date.parse(span.endedAt) === start &&
      Date.parse(span.startedAt) === start,
  );
  const pointX = (point: (typeof points)[number], index: number) =>
    simultaneous
      ? 85 + (600 * index) / Math.max(1, points.length - 1)
      : x(point.at);
  const y = (value: number, max: number) => 265 - (210 * value) / max;
  const path = (key: 'tokensIn' | 'tokensOut' | 'context' | 'cost') =>
    points
      .map(
        (p, i) =>
          `${i ? 'L' : 'M'}${pointX(p, i)},${key === 'context' ? contextY(p.context) : y(p[key], key === 'cost' ? maxCost : maxTokens)}`,
      )
      .join(' ');
  return (
    <Panel title="Cumulative usage & context">
      <div className="panel-body">
        <p className="small muted">
          {simultaneous
            ? 'All timestamps are equal; the horizontal axis shows event sequence, not elapsed time. '
            : 'Shared elapsed-time axis across turns. '}
          Cumulative tokens use the upper left axis; cost uses the upper right.
          Context has its own lower scale on the same time axis, showing
          compaction drops.
        </p>
        <ul className="trace-legend" aria-label="Chart legend">
          <li>━ Tokens in</li>
          <li className="trace-line-out">┄ Tokens out</li>
          <li className="trace-line-context">┅ Context size</li>
          <li className="trace-line-cost">··· Cost USD</li>
        </ul>
        <svg
          className="trace-chart"
          viewBox="0 0 800 520"
          role="img"
          aria-labelledby="trace-chart-title"
          aria-describedby="trace-chart-description"
        >
          <title id="trace-chart-title">
            Cumulative tokens, cost and context by turn
          </title>
          <desc id="trace-chart-description">
            Cumulative input and output tokens and cost increase over the run.
            Context size includes compaction drops. Exact values, turn numbers
            and event times are in the usage data table below.
          </desc>
          {[0, 0.5, 1].map((fraction) => (
            <g key={fraction}>
              <line
                x1="85"
                x2="685"
                y1={y(fraction, 1)}
                y2={y(fraction, 1)}
                className="trace-grid"
              />
              <text x="77" y={y(fraction, 1) + 4} textAnchor="end">
                {num(fraction * maxTokens)}
              </text>
              <text x="695" y={y(fraction, 1) + 4}>
                {money(fraction * maxCost)}
              </text>
            </g>
          ))}
          <text x="85" y="24">
            Cumulative tokens
          </text>
          <text x="685" y="24" textAnchor="end">
            USD
          </text>
          <text x="85" y="320">
            Context tokens
          </text>
          {[0, 0.5, 1].map((fraction) => (
            <g key={fraction}>
              <line
                x1="85"
                x2="685"
                y1={contextY(fraction * maxContext)}
                y2={contextY(fraction * maxContext)}
                className="trace-grid"
              />
              <text
                x="77"
                y={contextY(fraction * maxContext) + 4}
                textAnchor="end"
              >
                {num(fraction * maxContext)}
              </text>
            </g>
          ))}
          {[0, 0.5, 1].map((fraction) => (
            <text
              key={fraction}
              x={85 + fraction * 600}
              y="470"
              textAnchor="middle"
            >
              {simultaneous
                ? Math.round(1 + fraction * Math.max(0, points.length - 1))
                : `${((fraction * duration) / 1000).toFixed(1)} s`}
            </text>
          ))}
          <text x="385" y="500" textAnchor="middle">
            {simultaneous
              ? 'Event sequence across turns'
              : 'Elapsed time across turns'}
          </text>
          <path d={path('tokensIn')} className="trace-line-in" />
          <path
            d={path('tokensOut')}
            className="trace-line-out"
            strokeDasharray="8 4"
          />
          <path
            d={path('context')}
            className="trace-line-context"
            strokeDasharray="12 4 2 4"
          />
          <path
            d={path('cost')}
            className="trace-line-cost"
            strokeDasharray="2 5"
          />
          {points.map(
            (p, index) =>
              p.event === 'compaction' && (
                <circle
                  key={p.id}
                  cx={pointX(p, index)}
                  cy={contextY(p.context)}
                  r="4"
                  className="trace-drop"
                >
                  <title>Compaction: context {num(p.context)} tokens</title>
                </circle>
              ),
          )}
        </svg>
        <details>
          <summary>Show usage data table</summary>
          <div
            className="trace-scroll"
            role="region"
            aria-label="Usage data table scroll area"
            tabIndex={0}
          >
            <table aria-label="Cumulative usage data">
              <thead>
                <tr>
                  <th scope="col">Turn</th>
                  <th scope="col">Event</th>
                  <th scope="col">Elapsed (s)</th>
                  <th scope="col">Tokens in</th>
                  <th scope="col">Tokens out</th>
                  <th scope="col">Context</th>
                  <th scope="col">Cost USD</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.turn}</th>
                    <td>{p.event}</td>
                    <td>{((p.at - start) / 1000).toFixed(1)}</td>
                    <td>{num(p.tokensIn)}</td>
                    <td>{num(p.tokensOut)}</td>
                    <td>{num(p.context)}</td>
                    <td>{money(p.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </Panel>
  );
}
