import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AUTH_ENDPOINTS,
  PERSON_ROLES,
  type Person,
  type PersonRole,
} from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useRefresh, useWorkspace } from '../workspace';
import {
  PageHeader,
  Panel,
  QueryState,
  ActionButton,
} from '../components/ui';

function Member({ person }: { person: Person }) {
  const [roles, setRoles] = useState<PersonRole[]>(person.roles);
  const refresh = useRefresh();
  return (
    <div className="panel-body">
      <strong>{person.name}</strong>
      <div className="row">
        {PERSON_ROLES.map((role) => (
          <label key={role}>
            <input
              type="checkbox"
              checked={roles.includes(role)}
              onChange={(e) =>
                setRoles(
                  e.target.checked
                    ? [...roles, role]
                    : roles.filter((r) => r !== role),
                )
              }
            />
            {role}
          </label>
        ))}
        <ActionButton
          disabled={!roles.length}
          success="Roles saved"
          action={() =>
            refresh(() =>
              apiCall(AUTH_ENDPOINTS.setMemberRoles, {
                params: { id: person.id },
                body: { roles: roles as [PersonRole, ...PersonRole[]] },
              }),
            )
          }
        >
          Save {person.name} roles
        </ActionButton>
      </div>
    </div>
  );
}
export function SettingsPage() {
  const members = useData('members', () => apiCall(AUTH_ENDPOINTS.members));
  const { org, roles } = useWorkspace();
  const platform = roles.includes('platform');
  const tokens = useData(
    'agent-tokens',
    () =>
      platform
        ? apiCall(AUTH_ENDPOINTS.agentTokens)
        : Promise.resolve({ items: [] }),
    platform,
  );
  const refresh = useRefresh();
  const [agentId, setAgentId] = useState('');
  const [days, setDays] = useState(30);
  const [token, setToken] = useState('');
  return (
    <>
      <PageHeader
        title="Settings"
        eyebrow="ACCESS CONTROL"
        description="Verified members, server-enforced roles and scoped agent credentials."
      >
        {platform || roles.includes('em') ? (
          <Link className="button" to="/settings/integrations">
            Integrations
          </Link>
        ) : (
          <span
            className="badge"
            title="Sign in as Lee (Platform) or Maya (EM)"
          >
            Integrations · Platform only
          </span>
        )}
      </PageHeader>
      <Panel title="Members & roles" meta="Only platform can change roles">
        <QueryState query={members}>
          {members.data?.items.map((p) => (
            <Member key={p.id + p.roles.join()} person={p} />
          ))}
        </QueryState>
      </Panel>
      <Panel
        title="Agent API tokens"
        className="space-top"
        meta="Platform only · one active token per agent"
      >
        {!platform && (
          <p className="panel-body notice small" role="note">
            Sign in as Lee (Platform) to list, create or revoke agent tokens.
          </p>
        )}
        <p className="panel-body muted">
          Creating a token rotates the previous credential. Copy it once; only
          its hash is stored. Revocation and expiry apply to REST and MCP.
        </p>
        <div className="panel-body row">
          <label>
            Agent
            <select
              aria-label="Token agent"
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
            >
              <option value="">Select agent</option>
              {org?.agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Expires in days
            <input
              aria-label="Token expiry days"
              type="number"
              min={1}
              max={90}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </label>
          <ActionButton
            disabled={!agentId || !platform}
            success="Token created"
            action={() =>
              refresh(async () => {
                const result = await apiCall(AUTH_ENDPOINTS.createAgentToken, {
                  body: { agentId, expiresInDays: days },
                });
                setToken(result.token);
              })
            }
          >
            Create / rotate token
          </ActionButton>
        </div>
        {token && (
          <div className="notice panel-body">
            <label>
              Copy now — shown only once
              <input aria-label="New agent token" readOnly value={token} />
            </label>
            <button onClick={() => setToken('')}>Dismiss token</button>
          </div>
        )}
        <QueryState query={tokens}>
          {tokens.data?.items.map((t) => (
            <div className="panel-body row between" key={t.agentId}>
              <div>
                <strong>
                  {org?.agents.find((a) => a.id === t.agentId)?.name ??
                    t.agentId}
                </strong>
                <p className="small">
                  Last used: {t.lastUsedAt ?? 'Never'} · expires: {t.expiresAt}{' '}
                  · {t.revokedAt ? 'Revoked' : 'Active'}
                </p>
              </div>
              <ActionButton
                disabled={!!t.revokedAt}
                success="Token revoked"
                action={() =>
                  refresh(() =>
                    apiCall(AUTH_ENDPOINTS.revokeAgentToken, {
                      params: { id: t.agentId },
                    }),
                  )
                }
              >
                Revoke token
              </ActionButton>
            </div>
          ))}
        </QueryState>
      </Panel>
    </>
  );
}
