"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge, Card, EmptyState, ErrorNote, InfoNote, Loading, WarnNote } from "@/components/ui";
import {
  ApiError,
  exportSandboxToFlightdeck,
  getFlightdeckExports,
  getFlightdeckStatus,
  type FlightdeckSandboxExport,
  type FlightdeckStatus,
} from "@/lib/api";
import { effectLabel, isFlightdeckRunId, policyVerdict } from "@/lib/flightdeck";

function message(err: unknown): string {
  return err instanceof ApiError ? err.detail : "Could not reach the API.";
}

function count(value: number | undefined): string {
  return value === undefined ? "—" : value.toLocaleString("en-US");
}

export default function FlightdeckClient({ runId }: { runId: string }) {
  const [status, setStatus] = useState<FlightdeckStatus | null>(null);
  const [sandboxes, setSandboxes] = useState<FlightdeckSandboxExport[] | null>(null);
  const [runIds, setRunIds] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([getFlightdeckStatus(), getFlightdeckExports(runId)])
      .then(([nextStatus, exports]) => {
        if (!active) return;
        setStatus(nextStatus);
        setSandboxes(exports.sandboxes);
      })
      .catch((err) => {
        if (active) setError(message(err));
      });
    return () => {
      active = false;
    };
  }, [runId]);

  // Running sandboxes become sendable when they finish, without a reload.
  const waiting = sandboxes?.some((sandbox) => !sandbox.exportable) ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      getFlightdeckExports(runId)
        .then((exports) => setSandboxes(exports.sandboxes))
        .catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, runId]);

  async function send(sandbox: FlightdeckSandboxExport, newRun: boolean) {
    setBusy(sandbox.sandbox_id);
    setError("");
    try {
      const typed = (runIds[sandbox.sandbox_id] ?? "").trim();
      const report = await exportSandboxToFlightdeck(sandbox.sandbox_id, {
        ...(typed ? { flightdeck_run_id: typed } : {}),
        ...(newRun ? { new_run: true } : {}),
      });
      setSandboxes(
        (current) =>
          current?.map((s) => (s.sandbox_id === sandbox.sandbox_id ? { ...s, report } : s)) ??
          null,
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  }

  const tokenMode = status?.mode === "token";
  const ready = Boolean(status?.enabled && status.reachable);

  return (
    <main className="container">
      <div className="page-header">
        <div>
          <span className="kicker">Run · Flightdeck</span>
          <h1>Flightdeck</h1>
          <p className="subtitle">
            Send each finished sandbox to Flightdeck to see its trace there and what
            Flightdeck&apos;s policy would have allowed.
          </p>
        </div>
        <Link className="btn btn--sm" href={`/runs/${runId}`}>
          ← Run
        </Link>
      </div>

      {error && <ErrorNote title="Flightdeck request failed">{error}</ErrorNote>}
      {!status && !error && <Loading label="Checking Flightdeck…" />}
      {status && !status.enabled && (
        <InfoNote>
          Flightdeck is not connected. This workspace runs standalone; set{" "}
          <code>FLIGHTDECK_URL</code> on the API to turn the bridge on.
        </InfoNote>
      )}
      {status?.enabled && !status.reachable && (
        <WarnNote>
          Flightdeck at <span className="mono">{status.url}</span> is not reachable. Check that
          it is running, then reload.
        </WarnNote>
      )}
      {status?.enabled && status.reachable && status.detail && <WarnNote>{status.detail}</WarnNote>}

      {status?.enabled && sandboxes?.length === 0 && (
        <EmptyState>This run has no sandboxes yet.</EmptyState>
      )}
      {status?.enabled &&
        sandboxes?.map((sandbox) => {
          const report = sandbox.report;
          const verdict = policyVerdict(report?.policy ?? null);
          const typed = runIds[sandbox.sandbox_id] ?? "";
          const working = busy === sandbox.sandbox_id;
          const invalidId = typed.trim() !== "" && !isFlightdeckRunId(typed);
          const needsId = tokenMode && !report && typed.trim() === "";
          const disabled =
            !ready || busy !== null || !sandbox.exportable || invalidId || needsId;
          return (
            <Card
              key={sandbox.sandbox_id}
              title={sandbox.name ?? sandbox.sandbox_id.slice(0, 8)}
              actions={
                report ? <Badge tone={verdict.tone}>{verdict.label}</Badge> : <Badge>Not sent</Badge>
              }
            >
              <p className="faint">
                {sandbox.adapter ?? "harness"} · <span className="mono">{sandbox.model}</span> ·{" "}
                {sandbox.status}
              </p>

              {report && (
                <>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Spans sent</th>
                        <th>Model calls</th>
                        <th>Tool calls</th>
                        <th>Tool errors</th>
                        <th>Peak context</th>
                        <th>Cache hits</th>
                        <th>Actions allowed</th>
                        <th>Taint</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{count(report.spans.accepted + report.spans.duplicates)}</td>
                        <td>{count(report.trace_summary?.modelCalls)}</td>
                        <td>{count(report.trace_summary?.toolCalls)}</td>
                        <td>{count(report.trace_summary?.toolErrors)}</td>
                        <td>{count(report.trace_summary?.peakContextTokens)}</td>
                        <td>
                          {report.trace_summary?.cacheHitPct === undefined
                            ? "—"
                            : `${report.trace_summary.cacheHitPct.toFixed(1)}%`}
                        </td>
                        <td>
                          {report.policy && report.policy.replayed > 0
                            ? `${report.policy.allow} of ${report.policy.replayed}`
                            : "—"}
                        </td>
                        <td>{report.policy?.taint ?? "—"}</td>
                      </tr>
                    </tbody>
                  </table>
                  {report.spans.rejected > 0 && (
                    <WarnNote>
                      Flightdeck rejected {report.spans.rejected} of {report.spans.sent} spans.
                    </WarnNote>
                  )}
                  {report.policy && report.policy.skipped > 0 && (
                    <WarnNote>
                      {report.policy.skipped} more actions were not checked (per-export limit).
                    </WarnNote>
                  )}
                  {report.policy && report.policy.findings.length > 0 && (
                    <table className="table" style={{ marginTop: "1rem" }}>
                      <thead>
                        <tr>
                          <th>Policy result</th>
                          <th>Action</th>
                          <th>Target</th>
                          <th>Rule</th>
                          <th>Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {report.policy.findings.map((finding, index) => (
                          <tr key={`${finding.kind}:${finding.target}:${index}`}>
                            <td>
                              <Badge tone={finding.effect === "deny" ? "red" : "amber"}>
                                {effectLabel(finding.effect)}
                              </Badge>
                            </td>
                            <td className="mono">{finding.kind}</td>
                            <td className="mono" style={{ wordBreak: "break-all" }}>
                              {finding.target}
                            </td>
                            <td className="mono">{finding.rule_id}</td>
                            <td>{finding.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <p className="faint" style={{ marginTop: "0.75rem" }}>
                    Flightdeck run <span className="mono">{report.flightdeck_run_id}</span>
                    {report.run_url && (
                      <>
                        {" "}
                        ·{" "}
                        <a href={report.run_url} target="_blank" rel="noreferrer">
                          Open in Flightdeck ↗
                        </a>
                      </>
                    )}
                  </p>
                </>
              )}

              {!sandbox.exportable && (
                <p className="faint">This sandbox is still running; send it once it finishes.</p>
              )}
              <div className="row" style={{ marginTop: "0.75rem", alignItems: "flex-end" }}>
                {tokenMode && (
                  <div className="field" style={{ margin: 0, flex: "1 1 20rem" }}>
                    <label className="field__label" htmlFor={`fd-run-${sandbox.sandbox_id}`}>
                      Flightdeck run ID
                    </label>
                    <input
                      className="input mono"
                      id={`fd-run-${sandbox.sandbox_id}`}
                      placeholder={report?.flightdeck_run_id ?? "run_…"}
                      value={typed}
                      maxLength={40}
                      aria-invalid={invalidId}
                      onChange={(event) =>
                        setRunIds((current) => ({
                          ...current,
                          [sandbox.sandbox_id]: event.target.value,
                        }))
                      }
                    />
                  </div>
                )}
                <button
                  className="btn btn--primary"
                  type="button"
                  disabled={disabled}
                  onClick={() => void send(sandbox, false)}
                >
                  {working ? "Sending…" : report ? "Send again" : "Send to Flightdeck"}
                </button>
                {report && !tokenMode && (
                  <button
                    className="btn"
                    type="button"
                    disabled={disabled}
                    onClick={() => void send(sandbox, true)}
                  >
                    Send as new run
                  </button>
                )}
              </div>
              {invalidId && (
                <p className="faint" role="alert">
                  A Flightdeck run ID looks like run_ followed by 26 characters.
                </p>
              )}
            </Card>
          );
        })}
    </main>
  );
}
