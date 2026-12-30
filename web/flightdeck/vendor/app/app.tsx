import { Navigate, Route, Routes } from 'react-router-dom';
import { PERSONA_DEFAULT_ROUTE } from '@flightdeck/contracts';
import { Layout } from './layout';
import { usePersona } from './persona';
import { TowerPage } from './pages/tower';
import { PreflightPage } from './pages/preflight';
import { RunsPage } from './pages/runs';
import { RunDetailPage } from './pages/run-detail';
import { ApprovalsPage } from './pages/approvals';
import { ArrivalsPage } from './pages/arrivals';
import { LandingCardPage } from './pages/landing-card';
import { OutcomesPage } from './pages/outcomes';
import { SpendPage } from './pages/spend';
import { OpsPage } from './pages/ops';
import { EfficiencyPage } from './pages/efficiency';
import { RepoContextPage } from './pages/repo-context';
import { PolicyPage } from './pages/policy';
import { LedgerPage } from './pages/ledger';
import { ContextPage } from './pages/context';
import { WorkspaceProvider } from './workspace';
import { PreviewPage } from './pages/preview';
import { IntegrationsPage } from './pages/integrations';
import { SettingsPage } from './pages/settings';
import { WhyPage } from './pages/why';
import { MyAgentsPage } from './pages/my-agents';
import { DigestPage } from './pages/digest';
import { RepoHealthPage } from './pages/repo-health';
import { PresenterProvider } from './presenter/presenter';

export function App() {
  const { persona } = usePersona();
  return (
    <PresenterProvider>
      <WorkspaceProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route
              index
              element={<Navigate to={PERSONA_DEFAULT_ROUTE[persona]} replace />}
            />
            <Route path="/why" element={<WhyPage />} />
            <Route path="/tower" element={<TowerPage />} />
            <Route path="/ops" element={<OpsPage />} />
            <Route path="/preflight" element={<PreflightPage />} />
            <Route path="/me" element={<MyAgentsPage />} />
            <Route path="/me/digest" element={<DigestPage />} />
            <Route path="/repos/health" element={<RepoHealthPage />} />
            <Route path="/runs" element={<RunsPage />} />
            <Route path="/runs/:id" element={<RunDetailPage />} />
            <Route path="/approvals" element={<ApprovalsPage />} />
            <Route path="/arrivals" element={<ArrivalsPage />} />
            <Route path="/changesets/:id" element={<LandingCardPage />} />
            <Route path="/outcomes" element={<OutcomesPage />} />
            <Route path="/outcomes/spend" element={<SpendPage />} />
            <Route path="/efficiency" element={<EfficiencyPage />} />
            <Route path="/repos/context" element={<RepoContextPage />} />
            <Route
              path="/repos/:repoId/context"
              element={<RepoContextPage />}
            />
            <Route path="/policy" element={<PolicyPage />} />
            <Route
              path="/settings/integrations"
              element={<IntegrationsPage />}
            />
            <Route path="/ledger" element={<LedgerPage />} />
            <Route path="/context" element={<ContextPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/preview/:id" element={<PreviewPage />} />
            <Route
              path="*"
              element={
                <section>
                  <h1 className="text-3xl font-semibold">Page not found</h1>
                </section>
              }
            />
          </Route>
        </Routes>
      </WorkspaceProvider>
    </PresenterProvider>
  );
}
