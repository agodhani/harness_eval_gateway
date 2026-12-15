import { useId, useState, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    tower: 'M12 3v18M5 21h14M8 9h8l-1 6H9zM4 5l3 2m13-2-3 2',
    preflight: 'M5 5h14v16H5zM9 3h6v4H9zM8 12h8m-8 4h5',
    runs: 'm9 5 10 7-10 7z',
    approvals: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12l3 3 5-6',
    arrivals: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
    outcomes: 'M4 3v18h17M8 16v-5m5 5V6m5 10v-8',
    policy: 'M6 3v18M18 3v18M3 8h6m6 8h6M3 8a3 3 0 1 0 6 0m6 8a3 3 0 1 0 6 0',
    ledger: 'M5 3h14v18H5zM8 7h8m-8 5h8m-8 5h5',
    context: 'M3 5h7l2 2 2-2h7v15h-7l-2 2-2-2H3zM12 7v15',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6',
    sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
    check: 'm5 12 4 4L19 6',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18m0 4v5l4 2',
    alert: 'm12 3 10 18H2zM12 9v5m0 3v1',
    close: 'm6 6 12 12M6 18 18 6',
    bolt: 'm13 2-9 12h7l-1 8 10-13h-7z',
    code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18',
    globe:
      'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name] ?? paths.code} />
    </svg>
  );
}
export function Badge({
  children,
  tone = '',
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function PageHeader({
  title,
  eyebrow,
  description,
  children,
}: {
  title: string;
  eyebrow: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="heading-actions">{children}</div>
    </div>
  );
}
export function Panel({
  title,
  meta,
  children,
  className = '',
  presenter,
  hint,
}: {
  title: string;
  meta?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Presenter-mode highlight target. */
  presenter?: string;
  /** How the panel's headline metric is computed. */
  hint?: string;
}) {
  return (
    <section className={`panel ${className}`} data-presenter={presenter}>
      <div className="panel-heading">
        <h2>
          {title}
          {hint && <MetricHint label={title} text={hint} />}
        </h2>
        {meta && <div className="muted small">{meta}</div>}
      </div>
      {children}
    </section>
  );
}
/** Accessible hover/focus tooltip explaining how a metric is computed. */
export function MetricHint({ label, text }: { label: string; text: string }) {
  const id = useId();
  return (
    <span className="metric-hint">
      <button
        type="button"
        className="metric-hint-button"
        aria-label={`How ${label} is computed`}
        aria-describedby={id}
      >
        ?
      </button>
      <span role="tooltip" id={id} className="metric-tooltip">
        {text}
      </span>
    </span>
  );
}
export function Stat({
  label,
  value,
  detail,
  tone,
  hint,
}: {
  label: string;
  value: ReactNode;
  detail: string;
  tone?: string;
  /** Required: every headline metric explains how it is computed. */
  hint: string;
}) {
  return (
    <div className="stat">
      <div className="muted small">
        {label}
        {hint && <MetricHint label={label} text={hint} />}
      </div>
      <strong>{value}</strong>
      <span className={`small ${tone ?? 'muted'}`}>{detail}</span>
    </div>
  );
}
export function Progress({
  value,
  tone = '',
  label = 'Progress',
}: {
  value: number;
  tone?: string;
  label?: string;
}) {
  return (
    <div
      className={`progress ${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  );
}
export function Empty({
  title = 'All clear',
  text = 'There’s nothing here right now.',
}: {
  title?: string;
  text?: string;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name="check" size={24} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
export function QueryState({
  query,
  children,
}: {
  query: Pick<UseQueryResult, 'isPending' | 'error' | 'refetch'>;
  children: ReactNode;
}) {
  if (query.isPending)
    return (
      <div className="skeleton" role="status" aria-label="Loading data">
        <span />
        <span />
        <span />
      </div>
    );
  if (query.error)
    return (
      <div className="error-state" role="alert">
        <Icon name="alert" />
        <div>
          <h3>We couldn’t load this view</h3>
          <p>{query.error.message}</p>
          <button onClick={() => void query.refetch()}>Try again</button>
        </div>
      </div>
    );
  return children;
}
export function ActionButton({
  children,
  action,
  className = '',
  disabled = false,
  success = 'Saved',
}: {
  children: ReactNode;
  action: () => Promise<unknown>;
  className?: string;
  disabled?: boolean;
  success?: string;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  return (
    <span className="action-wrap">
      <button
        className={className}
        disabled={pending || disabled}
        onClick={async () => {
          setPending(true);
          setMessage('');
          try {
            await action();
            setMessage(success);
            setError(false);
          } catch (e) {
            setMessage(e instanceof Error ? e.message : 'Request failed');
            setError(true);
          } finally {
            setPending(false);
          }
        }}
      >
        {pending ? 'Working…' : children}
      </button>
      {message && (
        <span
          role={error ? 'alert' : 'status'}
          className={error ? 'action-error small' : 'success small'}
        >
          {message}
        </span>
      )}
    </span>
  );
}
export function download(
  filename: string,
  content: string,
  type = 'text/plain',
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** USD with thousands separators and two decimals, e.g. $1,240.50. */
export const money = (n: number) => usd.format(n);
/** Ratio (0–1) as a whole percentage, e.g. 0.784 → 78%. */
export const pct = (n: number) => `${Math.round(n * 100)}%`;
/** Integer with thousands separators, e.g. 18402 → 18,402. */
export const num = (n: number) => integer.format(Math.round(n));
/** Minutes as a compact duration, e.g. 95 → 1h 35m. */
export const duration = (minutes: number) => {
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
};
export const humanize = (value: string) =>
  value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const shortId = (id: string) =>
  `${id.split('_')[0]}_${id.split('_')[1]?.slice(6, 10)}…${id.slice(-6)}`;
