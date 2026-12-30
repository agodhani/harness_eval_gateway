import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useRefresh, useWorkspace } from '../workspace';
import {
  ActionButton,
  Badge,
  Empty,
  PageHeader,
  Panel,
  QueryState,
} from '../components/ui';

const labels = { scm: 'SCM', ci: 'CI', tracker: 'Tracker', webhook: 'Webhook' };

export function IntegrationsPage() {
  const { roles } = useWorkspace();
  if (roles.includes('platform') || roles.includes('em'))
    return <IntegrationsView canSync={roles.includes('platform')} />;
  return (
    <>
      <PageHeader
        title="Integrations"
        eyebrow="CONNECT THE CONTROL TOWER"
        description="Connect source control, CI and your issue tracker. Simulation stays offline by default."
      />
      <Empty
        title="Platform only"
        text="Integration settings are managed by Platform (EMs can view status). Sign in as Lee (Platform) or Maya (EM)."
      />
    </>
  );
}

function IntegrationsView({ canSync }: { canSync: boolean }) {
  const { headers } = useWorkspace();
  const refresh = useRefresh();
  const query = useData('integrations', (h) =>
    apiCall(ENDPOINTS.listIntegrations, { headers: h }),
  );
  return (
    <>
      <PageHeader
        title="Integrations"
        eyebrow="CONNECT THE CONTROL TOWER"
        description="Connect source control, CI and your issue tracker. Simulation stays offline by default."
      />
      {!canSync && (
        <p className="notice small space-bottom" role="note">
          Read-only: syncing integrations is Platform only.
        </p>
      )}
      <QueryState query={query}>
        <div className="stack">
          {query.data?.items.map((integration) => (
            <Panel
              key={integration.kind}
              title={labels[integration.kind]}
              meta={
                <Badge tone={integration.mode === 'live' ? 'green' : 'amber'}>
                  {integration.mode === 'live' ? 'Live' : 'Simulated'}
                </Badge>
              }
            >
              <div className="panel-body stack">
                <div className="row between">
                  <strong>{integration.provider}</strong>
                  <Badge
                    tone={
                      integration.mode === 'simulated' || integration.connected
                        ? 'green'
                        : ''
                    }
                  >
                    {integration.mode === 'simulated'
                      ? 'Simulator active'
                      : integration.connected
                        ? 'Connected'
                        : 'Not connected'}
                  </Badge>
                </div>
                <p className="muted">{integration.detail}</p>
                <div className="muted small">
                  Last sync:{' '}
                  {integration.lastSyncAt ? (
                    <time dateTime={integration.lastSyncAt}>
                      {new Date(integration.lastSyncAt).toLocaleString()}
                    </time>
                  ) : (
                    'Never'
                  )}
                  {integration.lastSyncOk !== undefined && (
                    <span
                      className={
                        integration.lastSyncOk ? 'success' : 'action-error'
                      }
                    >
                      {' '}
                      · {integration.lastSyncOk ? 'OK' : 'Error'}
                    </span>
                  )}
                </div>
                {integration.lastError && (
                  <p role="alert" className="action-error small">
                    {integration.lastError}
                  </p>
                )}
                {integration.kind !== 'webhook' && (
                  <ActionButton
                    disabled={!canSync}
                    success="Sync complete"
                    action={async () => {
                      const kind = integration.kind;
                      if (kind === 'webhook') return;
                      const result = await refresh(() =>
                        apiCall(ENDPOINTS.syncIntegration, {
                          params: { kind },
                          headers,
                        }),
                      );
                      if (result.status.lastSyncOk === false)
                        throw new Error(
                          result.status.lastError ?? 'Sync failed',
                        );
                    }}
                  >
                    Sync now
                  </ActionButton>
                )}
              </div>
            </Panel>
          ))}
          {query.data && !query.data.items.length && (
            <Empty
              title="No integrations"
              text="No integration status is available for this workspace."
            />
          )}
        </div>
      </QueryState>
      <Panel title="How to connect" className="space-top">
        <div className="panel-body stack muted small">
          <p>
            Platform personas can sync integrations. Configure the server
            environment, then restart it. Never enter secrets in the browser.
          </p>
          <p>
            GitHub: <code>GITHUB_REPO</code> and <code>GITHUB_TOKEN</code>, or{' '}
            <code>GITHUB_APP_ID</code>, <code>GITHUB_APP_PRIVATE_KEY</code> (or{' '}
            <code>GITHUB_APP_PRIVATE_KEY_PATH</code>) and{' '}
            <code>GITHUB_APP_INSTALLATION_ID</code>. Enable CI with{' '}
            <code>FD_CI=github-actions</code>.
          </p>
          <p>
            Webhooks: set <code>GITHUB_WEBHOOK_SECRET</code> to enable verified
            ingestion.
          </p>
          <p>
            Jira: <code>FD_TRACKER=jira</code>, <code>JIRA_BASE_URL</code>,{' '}
            <code>JIRA_EMAIL</code>, <code>JIRA_API_TOKEN</code>,{' '}
            <code>JIRA_PROJECT</code>.
          </p>
          <p>
            Linear: <code>FD_TRACKER=linear</code>, <code>LINEAR_API_KEY</code>,{' '}
            <code>LINEAR_TEAM_KEY</code>.
          </p>
          <p>
            Per-org settings: <code>FD_INTEGRATIONS_CONFIG</code> points to a
            JSON file with environment-variable references, not secrets.{' '}
            <code>FD_SIM=1</code> or <code>true</code> forces simulation unless{' '}
            <code>FD_INTEGRATIONS_LIVE=1</code>.
          </p>
        </div>
      </Panel>
    </>
  );
}
