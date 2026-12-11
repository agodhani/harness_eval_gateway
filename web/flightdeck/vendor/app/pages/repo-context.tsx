import { Link, useParams } from 'react-router-dom';
import { ENDPOINTS } from '@flightdeck/contracts';
import { apiCall } from '../api/client';
import { useData, useWorkspace } from '../workspace';
import {
  ActionButton,
  Empty,
  PageHeader,
  Panel,
  QueryState,
  humanize,
} from '../components/ui';
import './efficiency.css';

export function RepoContextPage() {
  const { repoId } = useParams();
  const { org } = useWorkspace();
  return (
    <div className="repo-context-page stack">
      <PageHeader
        title="Repo context"
        eyebrow="REPOSITORY KNOWLEDGE"
        description="Keep the lessons. Skip the repeated discovery."
      />
      {!repoId ? (
        <Panel title="Choose a repository">
          {org ? (
            <ul>
              {org.repos.map((repo) => (
                <li key={repo.id}>
                  <Link to={`/repos/${repo.id}/context`}>{repo.name}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" aria-label="Loading data">
              Loading repositories…
            </p>
          )}
          {org && !org.repos.length && (
            <Empty
              title="No repositories"
              text="Repository knowledge appears when repositories are connected."
            />
          )}
        </Panel>
      ) : (
        <RepoPack repoId={repoId} />
      )}
    </div>
  );
}
function RepoPack({ repoId }: { repoId: string }) {
  const { org } = useWorkspace();
  const query = useData(
    'repo-context',
    (headers) =>
      apiCall(ENDPOINTS.getRepoContextPack, { headers, params: { repoId } }),
    repoId,
  );
  const pack = query.data;
  const number = (value: number) =>
    value.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return (
    <>
      <p>
        <Link to="/repos/context">Choose another repository</Link> ·{' '}
        {org?.repos.find((repo) => repo.id === repoId)?.name ?? repoId}
      </p>
      <QueryState query={query}>
        {pack && (
          <>
            <Panel
              title="Efficiency estimate"
              meta={`${pack.windowDays}-day window · ${pack.sourceRunCount} source runs`}
            >
              <dl className="efficiency-metrics">
                <div>
                  <dt>Pack tokens</dt>
                  <dd>{number(pack.estimate.packTokens)}</dd>
                </div>
                <div>
                  <dt>Tokens per run · before → after</dt>
                  <dd>
                    {number(pack.estimate.baselineTokensPerRun)} →{' '}
                    {number(pack.estimate.projectedTokensPerRun)}
                  </dd>
                </div>
                <div>
                  <dt>Turns per run · before → after</dt>
                  <dd>
                    {number(pack.estimate.baselineTurnsPerRun)} →{' '}
                    {number(pack.estimate.projectedTurnsPerRun)}
                  </dd>
                </div>
                <div>
                  <dt>Sample runs</dt>
                  <dd>{pack.estimate.sampleRuns}</dd>
                </div>
              </dl>
              <p>{pack.estimate.method}</p>
            </Panel>
            <Panel title="Failure modes">
              {pack.failureModes.length ? (
                <ul>
                  {pack.failureModes.map((mode, i) => (
                    <li key={i}>
                      <strong>
                        {humanize(mode.kind)} · {mode.count}
                      </strong>
                      : {mode.summary}
                      {mode.paths.length > 0 && <p>{mode.paths.join(', ')}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No failure modes in this window.</p>
              )}
            </Panel>
            <Panel title="Reviewer-enforced conventions">
              {pack.conventions.length ? (
                <ul>
                  {pack.conventions.map((rule, i) => (
                    <li key={i}>
                      <strong>{rule.scopeGlobs.join(', ')}</strong>
                      <p>{rule.body}</p>
                      <span className="muted small">
                        {humanize(rule.source)} · {rule.occurrences} occurrences
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No conventions yet.</p>
              )}
            </Panel>
            <Panel title="Hot files">
              {pack.hotFiles.length ? (
                <div
                  className="table-scroll"
                  role="region"
                  tabIndex={0}
                  aria-label="Scrollable hot files"
                >
                  <table aria-label="Hot files">
                    <thead>
                      <tr>
                        <th scope="col">Path</th>
                        <th scope="col">Changes</th>
                        <th scope="col">Reworks</th>
                        <th scope="col">Reads</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pack.hotFiles.map((file) => (
                        <tr key={file.path}>
                          <th scope="row">{file.path}</th>
                          <td>{file.changes}</td>
                          <td>{file.reworks}</td>
                          <td>{file.reads}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>No hot files yet.</p>
              )}
            </Panel>
            <Panel title="Flaky tests">
              {pack.flakyTests.length ? (
                <ul>
                  {pack.flakyTests.map((test) => (
                    <li key={test.name}>
                      <strong>{test.name}</strong> · {test.failures} failed ·{' '}
                      {test.passes} passed
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No named flaky tests in this window.</p>
              )}
            </Panel>
            <Panel title="Agent hints">
              {pack.hints.length ? (
                <ul>
                  {pack.hints.map((hint) => (
                    <li key={hint}>{hint}</li>
                  ))}
                </ul>
              ) : (
                <p>No hints yet.</p>
              )}
            </Panel>
            <Panel
              title="Markdown preview"
              meta={
                <ActionButton
                  success="Markdown copied"
                  action={() => navigator.clipboard.writeText(pack.markdown)}
                >
                  Copy Markdown
                </ActionButton>
              }
            >
              <pre tabIndex={0} role="region" aria-label="Repository Markdown">
                {pack.markdown}
              </pre>
            </Panel>
          </>
        )}
      </QueryState>
    </>
  );
}
