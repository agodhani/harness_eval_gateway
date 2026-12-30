import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ENDPOINTS,
  AUTH_ENDPOINTS,
  PERSONAS,
  type GetOrgResponse,
} from '@flightdeck/contracts';
import { apiCall } from './api/client';
import { retryPolicy } from './api/retry';
import { usePersona, PERSONA_LABELS, PERSONA_PREVIEWS } from './persona';
import { Icon } from './components/ui';

const Workspace = createContext<
  | {
      team: string;
      setTeam: (value: string) => void;
      org?: GetOrgResponse;
      headers: Record<string, string>;
      demoIdentity: boolean;
      /** Verified roles of the signed-in person. */
      roles: readonly string[];
    }
  | undefined
>(undefined);
export const MOCK_MODE = (globalThis as { __FLIGHTDECK_MOCK__?: boolean }).__FLIGHTDECK_MOCK__ === true;
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [team, setTeam] = useState('');
  const { persona, setPersona } = usePersona();
  const [loginError, setLoginError] = useState('');
  useEffect(() => {
    try {
      document.documentElement.dataset.theme =
        localStorage.getItem('flightdeck.theme') === 'light' ? 'light' : 'dark';
    } catch {
      document.documentElement.dataset.theme = 'dark';
    }
  }, []);
  const session = useQuery({
    queryKey: ['session', persona],
    queryFn: () => apiCall(AUTH_ENDPOINTS.session),
    enabled: !MOCK_MODE,
    ...retryPolicy(0),
  });
  const org = useQuery({
    queryKey: ['org'],
    queryFn: () => apiCall(ENDPOINTS.getOrg),
    enabled: MOCK_MODE || !!session.data?.person,
  });
  const names = {
    maya_em: 'maya',
    dev_reviewer: 'dev',
    priya_dev: 'priya',
    sam_security: 'sam',
    lee_platform: 'lee',
    finn_finops: 'finn',
    dana_devops: 'dana',
  };
  const person = org.data?.people.find(
    (p) =>
      p.handle.toLowerCase() === names[persona] ||
      p.name.toLowerCase().startsWith(names[persona]),
  );
  const headers: Record<string, string> = {
    'X-Flightdeck-Persona': persona,
    ...(MOCK_MODE && person ? { 'X-Flightdeck-Actor': person.id } : {}),
  };
  if (!MOCK_MODE && !session.data?.person)
    return (
      <main className="sign-in-page">
        <section className="sign-in-card" aria-labelledby="sign-in-title">
          <div className="sign-in-brand">
            <span className="brand-mark">
              <Icon name="tower" size={28} />
            </span>
            <strong>Flightdeck</strong>
          </div>
          <p className="sign-in-tagline">
            One control plane. Every coding agent.
          </p>
          <h1 id="sign-in-title">Sign in to Flightdeck</h1>
          {session.isPending ? (
            <p role="status">Checking session…</p>
          ) : session.data?.oidcConfigured ? (
            <a className="button primary" href="/flightdeck-api/api/v1/auth/oidc/login">
              Sign in with SSO
            </a>
          ) : session.data?.demo ? (
            <>
              <p>
                Demo identity — local simulation only. Pick a persona to sign
                in.
              </p>
              <div className="persona-tiles">
                {PERSONAS.map((p) => (
                  <button
                    className="persona-tile"
                    key={p}
                    aria-label={PERSONA_LABELS[p]}
                    aria-describedby={`persona-preview-${p}`}
                    onClick={() => {
                      void setPersona(p)
                        .then(() => session.refetch())
                        .catch((e: Error) => setLoginError(e.message));
                    }}
                  >
                    <span className="persona-avatar" aria-hidden="true">
                      {PERSONA_LABELS[p][0]}
                    </span>
                    <strong>{PERSONA_LABELS[p]}</strong>
                    <span
                      className="persona-preview"
                      id={`persona-preview-${p}`}
                    >
                      {PERSONA_PREVIEWS[p]}
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p>
              {session.error?.message ??
                'SSO identity provider is not configured. Demo login is disabled.'}
            </p>
          )}
          {loginError && <p role="alert">{loginError}</p>}
        </section>
      </main>
    );
  return (
    <Workspace.Provider
      value={{
        team,
        setTeam,
        org: org.data,
        headers,
        demoIdentity: MOCK_MODE || !!session.data?.demo,
        roles: (MOCK_MODE ? person?.roles : session.data?.person?.roles) ?? [],
      }}
    >
      {children}
    </Workspace.Provider>
  );
}
export function useWorkspace() {
  const workspace = useContext(Workspace);
  if (!workspace) throw new Error('WorkspaceProvider required');
  return workspace;
}
export function useData<T>(
  key: string,
  load: (headers: Record<string, string>) => Promise<T>,
  extra: unknown = '',
) {
  const { headers, team } = useWorkspace();
  return useQuery({
    queryKey: [key, headers['X-Flightdeck-Persona'], team, extra],
    queryFn: () => load(headers),
  });
}
export function useRefresh() {
  const client = useQueryClient();
  return async <T,>(work: () => Promise<T>) => {
    const result = await work();
    await client.invalidateQueries();
    return result;
  };
}
export function useNames() {
  const { org } = useWorkspace();
  return {
    agent: (id?: string) =>
      org?.agents.find((a) => a.id === id)?.name ?? 'Unknown agent',
    person: (id?: string) =>
      org?.people.find((p) => p.id === id)?.name ?? 'Unassigned',
    ticket: (id: string) => id.slice(-6),
  };
}
