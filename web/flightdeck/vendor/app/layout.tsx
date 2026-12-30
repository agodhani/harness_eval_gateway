import { useEffect, useState, useRef, useMemo } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ENDPOINTS,
  PERSONAS,
  PersonaSchema,
  SIM_SCENARIOS,
  type SimScenario,
} from '@flightdeck/contracts';
import { PERSONA_LABELS, usePersona } from './persona';
import { useDemoPanel } from './hooks/use-demo-panel';
import { useEventStream } from './hooks/use-event-stream';
import { apiCall } from './api/client';
import { useWorkspace, MOCK_MODE } from './workspace';
import { Icon, ActionButton, humanize } from './components/ui';
import { usePresenter } from './presenter/presenter';
import { PresenterOverlay } from './presenter/overlay';

const nav = [
  ['Tower', '/tower', 'tower'],
  ['Ops', '/ops', 'tower'],
  ['Pre-flight', '/preflight', 'preflight'],
  ['My agents', '/me', 'bolt'],
  ['Digest', '/me/digest', 'clock'],
  ['Runs', '/runs', 'runs'],
  ['Approvals', '/approvals', 'approvals'],
  ['Arrivals', '/arrivals', 'arrivals'],
  ['Outcomes', '/outcomes', 'outcomes'],
  ['Spend', '/outcomes/spend', 'outcomes'],
  ['Repo health', '/repos/health', 'code'],
  ['Efficiency', '/efficiency', 'outcomes'],
  ['Policy', '/policy', 'policy'],
  ['Ledger', '/ledger', 'ledger'],
  ['Context', '/context', 'context'],
  ['Repo context', '/repos/context', 'context'],
  ['Settings', '/settings', 'policy'],
] as const;
const scenarioRoutes: Record<SimScenario, string> = {
  flood: '/arrivals',
  injection: '/approvals',
  collision: '/tower',
  looper: '/runs',
  incident: '/outcomes',
  'review-pattern': '/context',
};
export function Layout() {
  const { persona, setPersona } = usePersona();
  const { team, setTeam, org, headers, demoIdentity, roles } = useWorkspace();
  const visibleNav = useMemo(
    () =>
      nav.filter(
        ([title]) =>
          (title !== 'Spend' ||
            roles.some((role) =>
              ['finops', 'platform', 'em'].includes(role),
            )) &&
          (title !== 'Ops' ||
            roles.some((role) => ['devops', 'platform', 'em'].includes(role))),
      ),
    [roles],
  );
  const demo = useDemoPanel();
  const presenter = usePresenter();
  const closeDemo = demo.close;
  const navigate = useNavigate();
  const client = useQueryClient();
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('flightdeck.theme') ?? 'dark';
    } catch {
      return 'dark';
    }
  });
  const [search, setSearch] = useState(false);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stream = useEventStream((event) => {
    if (event.type === 'heartbeat' || event.type === 'ops.metrics') return;
    clearTimeout(refreshTimer.current);
    // Let in-flight refetches finish instead of restarting them on every
    // event; a scenario burst would otherwise pile up heavy reads.
    refreshTimer.current = setTimeout(
      () => void client.invalidateQueries(undefined, { cancelRefetch: false }),
      200,
    );
  });
  useEffect(() => () => clearTimeout(refreshTimer.current), []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('flightdeck.theme', theme);
    } catch {
      /* Keep in-memory theme. */
    }
  }, [theme]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearch((s) => !s);
      }
      if (e.key === 'Escape') {
        setSearch(false);
        closeDemo();
      }
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        e.preventDefault();
        navigate(visibleNav[Number(e.key) - 1]![1]);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [navigate, closeDemo, visibleNav]);
  return (
    <div className="shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand" aria-label="Flightdeck">
          <span className="brand-mark">
            <Icon name="tower" size={23} />
          </span>
          Flightdeck<span className="brand-beta">BETA</span>
        </NavLink>
        <div className="workspace-label">
          <span className="org-avatar">A</span>
          <div>
            <strong>{org?.org.name ?? 'Flightdeck'}</strong>
            <span>Engineering workspace</span>
          </div>
          <span className="muted">⌄</span>
        </div>
        <button className="search-button" onClick={() => setSearch(true)}>
          <Icon name="search" />
          Quick navigation<kbd>⌃ K</kbd>
        </button>
        <NavLink
          to="/why"
          className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
        >
          <Icon name="globe" />
          <span>Why Flightdeck</span>
        </NavLink>
        <div className="nav-label">WORKSPACE</div>
        <nav aria-label="Main navigation">
          {visibleNav.map(([title, path, icon], i) => (
            <NavLink
              key={path}
              to={path}
              end={path === '/outcomes' || path === '/me'}
              aria-label={title}
              className={({ isActive }) =>
                `nav-item ${isActive ? 'active' : ''}`
              }
            >
              <Icon name={icon} />
              <span>{title}</span>
              <span className="nav-key">{i + 1}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="protocol">
            <span className="live-dot" />
            <strong>Cooperative enforcement</strong>
            <p>MCP + sandbox in v1. Vendor enforcement is on the roadmap.</p>
          </div>
          <button
            className="theme-button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            <Icon name="sun" />
            <span>
              {theme === 'dark' ? 'Light appearance' : 'Dark appearance'}
            </span>
          </button>
          <div className="sidebar-footer">
            Flightdeck / v0.1 <span>Ctrl+. demo</span>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <div className="breadcrumbs">
            Workspace <span>/</span>
            <strong>{org?.org.name ?? 'Acme Pay'}</strong>
          </div>
          <div className="header-controls">
            <span
              className={`connection ${stream.connected ? 'success' : 'muted'}`}
              title={stream.error?.message}
            >
              <span
                className={`live-dot ${stream.connected ? '' : 'offline'}`}
              />
              {stream.connected
                ? 'Live'
                : stream.error
                  ? 'Reconnecting…'
                  : 'Connecting…'}
            </span>
            <span className="demo-label">
              {MOCK_MODE ? 'ILLUSTRATIVE DEMO' : 'CONNECTED API'}
            </span>
            <label className="team-control">
              Team
              <select
                aria-label="Team"
                value={team}
                onChange={(e) => setTeam(e.target.value)}
              >
                <option value="">All teams</option>
                {org?.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            {demoIdentity && (
              <label className="persona-control">
                <span className="avatar">{PERSONA_LABELS[persona][0]}</span>
                <select
                  aria-label="Persona"
                  value={persona}
                  onChange={(e) =>
                    setPersona(PersonaSchema.parse(e.target.value))
                  }
                >
                  {PERSONAS.map((p) => (
                    <option value={p} key={p}>
                      {PERSONA_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </header>
        <main className={presenter.active ? 'presenter-page' : undefined}>
          {demoIdentity && (
            <div className="notice space-bottom" role="status">
              Demo identity · local simulation only · {PERSONA_LABELS[persona]}{' '}
              (not SSO)
            </div>
          )}
          <Outlet />
        </main>
        <footer className="page-footer">
          <span>One control plane. Every coding agent.</span>
          <span>
            {MOCK_MODE
              ? 'Seeded Acme Pay data · offline & deterministic'
              : 'Connected to Flightdeck API'}
          </span>
        </footer>
      </div>
      {search && (
        <div className="modal-backdrop" onClick={() => setSearch(false)}>
          <div
            className="command-menu"
            role="dialog"
            aria-label="Quick navigation"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="panel-heading">
              <h2>Go to…</h2>
              <button onClick={() => setSearch(false)}>Esc</button>
            </div>
            {nav.map(([title, path, icon], i) => (
              <button
                key={path}
                onClick={() => {
                  navigate(path);
                  setSearch(false);
                }}
              >
                <Icon name={icon} />
                {title}
                <kbd>Alt {i + 1}</kbd>
              </button>
            ))}
          </div>
        </div>
      )}
      {presenter.active && <PresenterOverlay />}
      {demo.open && (
        <aside aria-label="Demo panel" className="demo-panel">
          <div className="panel-heading">
            <div>
              <div className="eyebrow">PRESENTER CONTROLS</div>
              <h2>Make the tower move</h2>
            </div>
            <button aria-label="Close demo panel" onClick={demo.close}>
              <Icon name="close" />
            </button>
          </div>
          <p className="muted small">
            Deterministic scenarios. No external calls.
          </p>
          <button
            type="button"
            className="primary presenter-toggle"
            aria-pressed={presenter.active}
            onClick={() => {
              if (presenter.active) presenter.stop();
              else {
                presenter.start();
                demo.close();
              }
            }}
          >
            <Icon name="runs" />
            {presenter.active ? 'Exit presenter mode' : 'Start presenter mode'}
          </button>
          <div className="scenario-grid">
            {SIM_SCENARIOS.map((name) => (
              <ActionButton
                key={name}
                success="Scenario started"
                action={async () => {
                  await apiCall(ENDPOINTS.runScenario, {
                    params: { name },
                    headers,
                  });
                  await client.invalidateQueries();
                  navigate(scenarioRoutes[name]);
                }}
              >
                <Icon name="bolt" />
                {humanize(name.replace('-', ' '))}
              </ActionButton>
            ))}
          </div>
          <div className="demo-tools">
            <ActionButton
              success="Clock stepped"
              disabled={!MOCK_MODE && !roles.includes('platform')}
              action={() =>
                apiCall(ENDPOINTS.simClock, {
                  body: { action: 'step' },
                  headers,
                })
              }
            >
              Step clock
              {!MOCK_MODE && !roles.includes('platform') && ' · Platform only'}
            </ActionButton>
            {MOCK_MODE && (
              <ActionButton
                success="Demo chain altered"
                action={async () => {
                  const { store } = await import('./mocks/store');
                  store.tampered = true;
                  await client.invalidateQueries();
                  navigate('/ledger');
                }}
              >
                Tamper ledger (demo)
              </ActionButton>
            )}
          </div>
          <p className="muted small">Ctrl+. to toggle · Escape to dismiss</p>
        </aside>
      )}
    </div>
  );
}
