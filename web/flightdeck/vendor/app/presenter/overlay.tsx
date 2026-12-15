import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { usePersona } from '../persona';
import { useWorkspace } from '../workspace';
import { Icon } from '../components/ui';
import { usePresenter } from './presenter';
import { PRESENTER_STEPS, type PresenterStep } from './steps';
import { placeCallout } from './placement';

type Rect = { top: number; left: number; width: number; height: number };
const CALLOUT_WIDTH = 380;

function PreparationMask() {
  const [rect, setRect] = useState<Rect>();
  useLayoutEffect(() => {
    const measure = () => {
      const r = document.querySelector('main')?.getBoundingClientRect();
      if (r)
        setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    measure();
    const timer = setInterval(measure, 100);
    window.addEventListener('resize', measure);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, []);
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        ...rect,
        background: 'var(--bg)',
        zIndex: 59,
        padding: 36,
      }}
    >
      Preparing…
    </div>
  );
}

/** Tracks the highlighted element's viewport rectangle. */
function useTargetRect(target: string, enabled: boolean) {
  const [rect, setRect] = useState<Rect>();
  useEffect(() => {
    setRect(undefined);
    if (!enabled) return;
    let scrolled = false;
    function measure() {
      const el = document.querySelector<HTMLElement>(
        `[data-presenter="${target}"]`,
      );
      if (!el) return setRect(undefined);
      if (!scrolled) {
        scrolled = true;
        const header = document
          .querySelector('.topbar')
          ?.getBoundingClientRect();
        const heading = document.querySelector('main h1');
        const top = (header?.height ?? 64) + 12;
        const bottom =
          document.querySelector('.presenter-bar')?.getBoundingClientRect()
            .top ?? window.innerHeight;
        const r = el.getBoundingClientRect();
        const h = heading?.getBoundingClientRect();
        const start = h && r.bottom - h.top <= bottom - top ? h.top : r.top;
        document.scrollingElement?.scrollBy?.(0, start - top);
      }
      const r = el.getBoundingClientRect();
      setRect((prev) =>
        prev &&
        prev.top === r.top &&
        prev.left === r.left &&
        prev.width === r.width &&
        prev.height === r.height
          ? prev
          : { top: r.top, left: r.left, width: r.width, height: r.height },
      );
    }
    measure();
    const timer = setInterval(measure, 250);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [target, enabled]);
  return rect;
}

const CONTROLS =
  '.sidebar, .topbar, main h1, main a[href], main button, main input, main select, main textarea, main [role="button"]';

/** Scenario runs in flight, keyed by step id, so a prefetched run is awaited, not repeated. */
const inflight = new Map<string, Promise<void>>();

/** Page headings and controls the callout should not cover. */
function controlBoxes() {
  const boxes: Rect[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(CONTROLS)) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.bottom < 0 || r.top > window.innerHeight) continue;
    boxes.push({ top: r.top, left: r.left, width: r.width, height: r.height });
  }
  return boxes;
}

export function PresenterOverlay() {
  const presenter = usePresenter();
  const { org, setTeam } = useWorkspace();
  const { persona, setPersona } = usePersona();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [status, setStatus] = useState<'running' | 'ready' | 'error'>(
    'running',
  );
  const [error, setError] = useState('');
  const executed = useRef('');
  const { index, ran, resetting, markRan } = presenter;
  const step = PRESENTER_STEPS[index]!;
  const last = index === PRESENTER_STEPS.length - 1;
  function scenario(target: PresenterStep) {
    if (!target.scenario || ran.includes(target.id)) return Promise.resolve();
    let run = inflight.get(target.id);
    if (!run) {
      run = apiCall(ENDPOINTS.runScenario, {
        params: { name: target.scenario },
        headers: { 'X-Flightdeck-Persona': target.persona },
      }).then(async () => {
        markRan(target.id);
        void client.invalidateQueries(undefined, { cancelRefetch: false });
      });
      inflight.set(target.id, run);
      run.catch(() => inflight.delete(target.id));
    }
    return run;
  }
  useEffect(() => {
    if (resetting) {
      executed.current = '';
      inflight.clear();
      return;
    }
    if (!org || executed.current === step.id) return;
    executed.current = step.id;
    void (async () => {
      setStatus('running');
      setError('');
      try {
        if (persona !== step.persona) await setPersona(step.persona);
        const headers = { 'X-Flightdeck-Persona': step.persona };
        setTeam(
          step.team
            ? (org.teams.find((t) => t.name === step.team)?.id ?? '')
            : '',
        );
        const stage = typeof step.route === 'string' ? step.route : step.stage;
        if (stage) navigate(stage);
        await scenario(step);
        if (typeof step.route !== 'string')
          navigate(await step.route({ org, headers }));
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        if (step.scenario) {
          await client.refetchQueries(
            { type: 'active' },
            { throwOnError: true },
          );
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          );
        }
        setStatus('ready');
        const next = PRESENTER_STEPS[index + 1];
        if (next?.prefetch) void scenario(next).catch(() => {});
      } catch (e) {
        executed.current = '';
        setError(e instanceof Error ? e.message : 'Step failed');
        setStatus('error');
      }
    })();
    // Each step runs once per visit; persona/ran changes are its own effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id, org, resetting]);
  const rect = useTargetRect(step.target, status === 'ready' && !resetting);
  const busy = status === 'running' || resetting;
  const callout = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number }>();
  useLayoutEffect(() => {
    if (!rect) return setPosition(undefined);
    const height = callout.current?.offsetHeight || 170;
    const barTop =
      bar.current?.getBoundingClientRect().top ?? window.innerHeight;
    const next = placeCallout(
      rect,
      { width: CALLOUT_WIDTH, height },
      {
        width: window.innerWidth,
        height: Math.min(window.innerHeight, barTop),
      },
      controlBoxes(),
      14,
      [...document.querySelectorAll('.sidebar')].map((el) =>
        el.getBoundingClientRect(),
      ),
    );
    setPosition((prev) =>
      prev && prev.top === next.top && prev.left === next.left
        ? prev
        : { top: next.top, left: next.left },
    );
  }, [rect, step.id]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, select, [contenteditable]')) return;
      if (busy) return;
      if (e.key === 'PageDown' || (e.key === 'ArrowRight' && e.altKey))
        presenter.go(index + 1);
      if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && e.altKey))
        presenter.go(index - 1);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, index, presenter]);
  return (
    <>
      {busy && <PreparationMask />}
      {rect && (
        <>
          <div
            className="presenter-ring"
            aria-hidden="true"
            data-testid="presenter-ring"
            style={{
              top: rect.top - 6,
              left: rect.left - 6,
              width: rect.width + 12,
              height: rect.height + 12,
            }}
          />
          <div
            className="presenter-callout"
            role="note"
            aria-label="Why this matters"
            ref={callout}
            data-testid="presenter-callout"
            style={{
              width: CALLOUT_WIDTH,
              top: position?.top ?? rect.top + rect.height + 14,
              left: position?.left ?? rect.left,
              visibility: position ? 'visible' : 'hidden',
            }}
          >
            <div className="eyebrow">WHY IT MATTERS</div>
            <p>{step.value}</p>
            {step.stat && (
              <p className="presenter-stat">
                <Icon name="outcomes" size={14} />
                <span>{step.stat}</span>
              </p>
            )}
          </div>
        </>
      )}
      <aside className="presenter-bar" aria-label="Presenter mode" ref={bar}>
        <div className="presenter-meta">
          <div className="eyebrow">
            STEP {index + 1} OF {PRESENTER_STEPS.length} · {step.time} ·{' '}
            {step.beat.toUpperCase()}
          </div>
          <h2>{step.title}</h2>
          <p className="presenter-line">“{step.line}”</p>
          {busy && (
            <div
              className="presenter-progress"
              role="progressbar"
              aria-label="Preparing step"
            >
              <span />
            </div>
          )}
          <ol className="presenter-dots" aria-label="Demo steps">
            {PRESENTER_STEPS.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={i === index ? 'active' : i < index ? 'done' : ''}
                  aria-label={`Step ${i + 1}: ${s.beat}`}
                  aria-current={i === index ? 'step' : undefined}
                  disabled={busy}
                  onClick={() => presenter.go(i)}
                />
              </li>
            ))}
          </ol>
        </div>
        <div className="presenter-controls">
          <span
            className={`small ${status === 'error' || presenter.resetError ? 'action-error' : 'muted'}`}
            role="status"
            aria-live="polite"
          >
            {resetting
              ? 'Resetting demo to the deterministic seed…'
              : presenter.resetError
                ? presenter.resetError
                : status === 'running'
                  ? step.scenario && !ran.includes(step.id)
                    ? `Running ${step.scenario} scenario…`
                    : 'Loading step…'
                  : status === 'error'
                    ? error
                    : 'Ready'}
          </span>
          <div className="row">
            <button
              type="button"
              disabled={busy || index === 0}
              onClick={() => presenter.go(index - 1)}
            >
              ← Back
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || last}
              onClick={() => presenter.go(index + 1)}
            >
              Next →
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void presenter.reset()}
            >
              Reset demo
            </button>
            <button
              type="button"
              aria-label="Exit presenter mode"
              onClick={presenter.stop}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
