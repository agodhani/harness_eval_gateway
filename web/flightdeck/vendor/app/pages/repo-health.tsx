import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace } from '../workspace';
import {
  Empty,
  PageHeader,
  Panel,
  QueryState,
  Stat,
  duration,
  pct,
} from '../components/ui';

export function RepoHealthPage() {
  const { org } = useWorkspace();
  const repos = org?.repos ?? [];
  const [params, setParams] = useSearchParams();
  const picked = params.get('repo') ?? '';
  const setPicked = (repo: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('repo', repo);
        return next;
      },
      { replace: true },
    );
  const [windowDays, setWindowDays] = useState(30);
  const repoId =
    (repos.some((r) => r.id === picked) ? picked : undefined) ??
    repos[0]?.id ??
    '';
  const health = useData(
    'repo-health',
    (headers) =>
      repoId
        ? apiCall(ENDPOINTS.getRepoHealth, {
            headers,
            params: { repoId },
            query: { windowDays },
          })
        : Promise.resolve(null),
    `${repoId}:${windowDays}`,
  );
  const h = health.data;
  return (
    <div className="stack">
      <PageHeader
        title="Repo health"
        eyebrow="DEVELOPER · REPOS & SERVICES"
        description="How agents fare in each repository: success, review latency, and where they struggle."
      >
        <label className="field">
          Repository
          <select
            aria-label="Repository"
            value={repoId}
            onChange={(e) => setPicked(e.target.value)}
          >
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.githubFullName ?? r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Window
          <select
            aria-label="Window"
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value))}
          >
            {[7, 30, 90].map((d) => (
              <option key={d} value={d}>
                Last {d} days
              </option>
            ))}
          </select>
        </label>
      </PageHeader>
      <QueryState query={health}>
        {!h ? (
          <Empty
            title="No repositories"
            text="Connect a repository to see agent health."
          />
        ) : (
          <>
            <div className="stats">
              <Stat
                label="Agent success rate"
                value={h.successRate === null ? '—' : pct(h.successRate)}
                detail={`${h.merged} merged of ${h.finished} finished`}
                tone={
                  h.successRate !== null && h.successRate < 0.5
                    ? 'red'
                    : undefined
                }
                hint="Merged (incl. deployed) runs divided by finished runs (merged, bounced, reverted, abandoned) created in the window."
              />
              <Stat
                label="Agent runs"
                value={h.agentRuns}
                detail={`${h.bounced} bounced · ${h.reverted} reverted · ${h.abandoned} abandoned`}
                hint="Runs on tickets in this repository created within the window."
              />
              <Stat
                label="Review latency (median)"
                value={
                  h.reviewLatency.medianMinutes === null
                    ? '—'
                    : duration(h.reviewLatency.medianMinutes)
                }
                detail={`p90 ${h.reviewLatency.p90Minutes === null ? '—' : duration(h.reviewLatency.p90Minutes)} · ${h.reviewLatency.samples} reviews`}
                hint="Minutes from reviewer assignment to first response on agent-authored change sets in this repository."
              />
            </div>
            <div className="grid-2">
              <Panel
                title="Files agents struggle with"
                meta="Most failed runs touching the file"
              >
                {h.strugglingFiles.length ? (
                  <div className="table-scroll">
                    <table aria-label="Files agents struggle with">
                      <thead>
                        <tr>
                          <th scope="col">File</th>
                          <th scope="col">Runs</th>
                          <th scope="col">Failed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {h.strugglingFiles.map((f) => (
                          <tr key={f.path}>
                            <th scope="row" className="mono small">
                              {f.path}
                            </th>
                            <td>{f.runs}</td>
                            <td>{f.failures}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title="No struggle files"
                    text="No failed agent runs touched files in this window."
                  />
                )}
              </Panel>
              <Panel title="Services" meta="Agent outcomes by service area">
                {h.strugglingServices.length ? (
                  <div className="table-scroll">
                    <table aria-label="Services">
                      <thead>
                        <tr>
                          <th scope="col">Service</th>
                          <th scope="col">Runs</th>
                          <th scope="col">Failed</th>
                          <th scope="col">Success</th>
                        </tr>
                      </thead>
                      <tbody>
                        {h.strugglingServices.map((s) => (
                          <tr key={s.areaId}>
                            <th scope="row">{s.name}</th>
                            <td>{s.runs}</td>
                            <td>{s.failures}</td>
                            <td>
                              {s.successRate === null
                                ? '—'
                                : pct(s.successRate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title="No service data"
                    text="No agent runs touched service areas in this window."
                  />
                )}
              </Panel>
            </div>
            <Panel
              title="Flaky tests under agents"
              meta="Test commands that both failed and passed in agent runs"
            >
              {h.flakyTests.length ? (
                <div className="table-scroll">
                  <table aria-label="Flaky tests under agents">
                    <thead>
                      <tr>
                        <th scope="col">Test</th>
                        <th scope="col">Failures</th>
                        <th scope="col">Passes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {h.flakyTests.map((t) => (
                        <tr key={t.name}>
                          <th scope="row" className="mono small">
                            {t.name}
                          </th>
                          <td>{t.failures}</td>
                          <td>{t.passes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title="No flaky tests"
                  text="No test command both failed and passed under agents."
                />
              )}
            </Panel>
          </>
        )}
      </QueryState>
    </div>
  );
}
