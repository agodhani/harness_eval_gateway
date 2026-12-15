import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { AUTH_ENDPOINTS, ENDPOINTS } from '@flightdeck/contracts';
import { ApiError, apiCall } from '../api/client';
import { usePersona } from '../persona';
import { PRESENTER_STEPS } from './steps';

const STORAGE_KEY = 'flightdeck.presenter';
type Saved = { active: boolean; index: number; ran: string[] };
const MOCK = (globalThis as { __FLIGHTDECK_MOCK__?: boolean }).__FLIGHTDECK_MOCK__ === true;

function load(): Saved {
  const fallback = { active: false, index: 0, ran: [] };
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as Partial<Saved> | null;
    if (!saved) return fallback;
    return {
      active: !!saved.active,
      index: Math.min(
        Math.max(0, Number(saved.index) || 0),
        PRESENTER_STEPS.length - 1,
      ),
      ran: Array.isArray(saved.ran) ? saved.ran.map(String) : [],
    };
  } catch {
    return fallback;
  }
}
/** Explains why Reset demo is unavailable instead of surfacing a bare status. */
export function resetErrorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.response.error.code === 'sim_disabled')
      return 'Reset demo needs simulation: restart with `pnpm demo` or FD_SIM=1 FD_DEMO=1 pnpm dev.';
    if (error.status === 409) return error.response.error.message;
    if (error.status === 401 || error.status === 403)
      return 'Reset demo needs Maya (EM) or Lee (Platform); sign in with the demo login.';
  }
  return error instanceof Error ? error.message : 'Reset failed';
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Presenter = Saved & {
  resetting: boolean;
  resetError: string;
  start: () => void;
  stop: () => void;
  go: (index: number) => void;
  markRan: (id: string) => void;
  reset: () => Promise<void>;
};
const PresenterContext = createContext<Presenter | undefined>(undefined);

/** Waits for the restarted demo server: the old session no longer exists. */
async function waitForFreshServer() {
  for (let attempt = 0; attempt < 120; attempt++) {
    await sleep(attempt ? 500 : 250);
    try {
      const session = await apiCall(AUTH_ENDPOINTS.session);
      if (!session.person) return;
    } catch {
      /* Server restarting. */
    }
  }
  throw new Error('Demo server did not come back after reset');
}

export function PresenterProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [state, setState] = useState<Saved>(() => {
    const saved = load();
    const present = new URLSearchParams(location.search).get('present') === '1';
    return present ? { ...saved, active: true } : saved;
  });
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');
  const { setPersona } = usePersona();
  const client = useQueryClient();
  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* Keep in-memory presenter state. */
    }
  }, [state]);
  const go = useCallback(
    (index: number) =>
      setState((s) => ({
        ...s,
        index: Math.min(Math.max(0, index), PRESENTER_STEPS.length - 1),
      })),
    [],
  );
  const markRan = useCallback(
    (id: string) =>
      setState((s) => (s.ran.includes(id) ? s : { ...s, ran: [...s.ran, id] })),
    [],
  );
  const reset = useCallback(async () => {
    setResetting(true);
    setResetError('');
    try {
      await apiCall(ENDPOINTS.resetDemo, {
        headers: { 'X-Flightdeck-Persona': 'maya_em' },
      });
      if (!MOCK) await waitForFreshServer();
      await setPersona('maya_em');
      setState({ active: true, index: 0, ran: [] });
      await client.resetQueries();
    } catch (error) {
      setResetError(resetErrorMessage(error));
    } finally {
      setResetting(false);
    }
  }, [client, setPersona]);
  return (
    <PresenterContext.Provider
      value={{
        ...state,
        resetting,
        resetError,
        start: () => setState((s) => ({ ...s, active: true })),
        stop: () => setState((s) => ({ ...s, active: false })),
        go,
        markRan,
        reset,
      }}
    >
      {children}
    </PresenterContext.Provider>
  );
}
export function usePresenter() {
  const context = useContext(PresenterContext);
  if (!context) throw new Error('usePresenter requires PresenterProvider');
  return context;
}
