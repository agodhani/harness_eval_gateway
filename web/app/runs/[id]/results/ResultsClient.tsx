"use client";

/**
 * F8 — results matrix: sandboxes × rubric dimensions, score + expandable
 * rationale, overall score, artifact links, same-model-eval flag.
 *
 * Primary source: GET /api/runs/{id}/results. If that 404s (endpoint still
 * landing) but the run exists, falls back to per-sandbox
 * GET /api/sandboxes/{id}/scores and synthesizes the same matrix shape.
 * Polls while the run is non-terminal.
 *
 * PR5 adds eval iteration: a rubric-version selector (?rubric_version=) plus
 * re-score / edit-rubric controls ({@link RescoreControls}).
 *
 * PR34 adds the artifact file browser: a `📂 browse` chip per artifact row
 * opens {@link FileBrowser} — jailed file tree + size-capped viewer, with a
 * "diff vs" peer picker rendering server-side unified diffs in the PR10
 * merged-lane split idiom.
 */
import { capBadge, modeBadge, type JudgeBadge } from "@/lib/judgeBadges";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  artifactDownloadUrl,
  dimensionOrder,
  getRun,
  getRunResults,
  getRubricVersion,
  getSandboxScores,
  harnessConfigLabel,
  listEvents,
  postHumanScore,
  runModels,
  TERMINAL_RUN_STATUSES,
  type CheckerResult,
  type DimensionScore,
  type EventOut,
  type RubricDimension,
  type RunOut,
  type RunResults,
  type SandboxResult,
  type VotesSummary,
} from "@/lib/api";
import { formatTs, shortId } from "@/lib/format";
import { dimensionSpecMap, weightedDimTotal } from "@/lib/scoreMath";
import { specFromRun, stageResubmit } from "@/lib/resubmit";
import {
  fmtMeanSd,
  groupByCell,
  meanSd,
  stripTrialSuffix,
  trialIndex,
  type TrialGroup,
} from "@/lib/trialGroups";
import {
  Badge,
  Card,
  EmptyState,
  ErrorNote,
  InfoNote,
  Loading,
  statusTone,
  WarnNote,
} from "@/components/ui";
import ExportButtons from "@/components/ExportButtons";
import AnalyticsSection from "./AnalyticsSection";
import FileBrowser from "./FileBrowser";
import GridView from "./GridView";
import OutputView from "./OutputView";
import PairReview from "./PairReview";
import PreviewControls from "./PreviewControls";
import RescoreControls from "./RescoreControls";

const POLL_MS = 5_000;

function errMsg(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.detail;
  if (err instanceof Error) return err.message;
  return fallback;
}

function isTerminal(status: string): boolean {
  return TERMINAL_RUN_STATUSES.includes(status) || status === "cancelled";
}

/** `eval_scored` checkpoint payload → judge pipeline mode. Backend modes:
 * "agentic" (eval-sandbox miniloop wrote scores.json) vs "direct_fallback"
 * (single control-plane completion). */
function evalScoredMode(ev: EventOut): string | null {
  const p = ev.payload ?? {};
  if (p.phase !== "eval_scored" || typeof p.mode !== "string") return null;
  return p.mode;
}

function evalScoredVersion(ev: EventOut): number | null {
  const v = (ev.payload ?? {}).rubric_version;
  return typeof v === "number" ? v : null;
}

/** `eval_scored` checkpoint payload → the evidence ceiling applied. */
function evalScoredCap(ev: EventOut): unknown {
  return (ev.payload ?? {}).objective_cap ?? null;
}

function scoreTone(score: number): "good" | "mid" | "bad" {
  // MVP rubrics score 0–10; treat ≥8 strong, ≥5 middling, else weak.
  if (score >= 8) return "good";
  if (score >= 5) return "mid";
  return "bad";
}

/** PR29 — judge-disagreement badge threshold: a spread above this (max−min
 * across panel judges, on the rubric's own scale) means the cell's mean is
 * contested and worth a human look. */
const SPREAD_BADGE_THRESHOLD = 2;

/** PR29 — score-cell provenance badges (human override / checker /
 * judge-panel spread). Rendered right of the score value. */
function sourceBadges(entry: DimensionScore): React.ReactNode {
  const out: React.ReactNode[] = [];
  if (entry.source === "human") {
    out.push(
      <Badge
        key="src"
        tone="violet"
        title={
          entry.note
            ? `Human override — ${entry.note}`
            : "Human override — this score was set by hand and wins the cell outright"
        }
      >
        human
      </Badge>,
    );
  } else if (entry.source === "checker") {
    out.push(
      <Badge
        key="src"
        tone="gray"
        title="Deterministic checker measurement (suite_pass) — no judge authored it"
      >
        checker
      </Badge>,
    );
  }
  if (entry.spread != null && (entry.judge_count ?? 0) >= 2) {
    const hot = entry.spread > SPREAD_BADGE_THRESHOLD;
    out.push(
      <Badge
        key="spread"
        tone={hot ? "amber" : "gray"}
        title={`Judge spread ${entry.spread} across ${entry.judge_count} judges (max − min)${
          hot ? " — judges disagree; the mean is contested" : ""
        }`}
      >
        ±{entry.spread}
      </Badge>,
    );
  }
  return out.length ? (
    <span className="chip-row" style={{ display: "inline-flex", marginLeft: "0.3rem" }}>
      {out}
    </span>
  ) : null;
}

/** PR29 — the per-judge breakdown shown when a cell expands: each judge's
 * newest score + rationale, labelled by model (checker rows show
 * "checker"). */
function judgesBreakdown(entry: DimensionScore): React.ReactNode {
  const judges = entry.judges ?? [];
  if (judges.length === 0) return null;
  return (
    <div className="rationale" style={{ marginTop: "0.25rem" }}>
      {judges.map((j, i) => (
        <div key={i} className="dim-desc" style={{ marginBottom: "0.15rem" }}>
          <span className="mono">{j.judge_model ?? "checker"}</span>
          {": "}
          <span className={`score-value score-value--${scoreTone(j.score)}`}>
            {j.score}
          </span>
          {j.rationale ? ` — ${j.rationale}` : null}
        </div>
      ))}
    </div>
  );
}

/** PR29 — inline human-override editor inside a score cell: score +
 * optional rationale/note → POST /api/sandboxes/{id}/scores. The human row
 * wins its cell outright; judge verdicts stay attached under it. */
function HumanScoreForm({
  sandboxId,
  dimension,
  initialScore,
  onDone,
  onCancel,
}: {
  sandboxId: string;
  dimension: string;
  initialScore: number;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [score, setScore] = useState(String(initialScore));
  const [rationale, setRationale] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const val = Number(score);
  const valid = score.trim() !== "" && Number.isFinite(val);

  async function save() {
    if (!valid) return;
    setBusy(true);
    setErr(null);
    try {
      await postHumanScore(sandboxId, {
        dimension,
        score: val,
        rationale: rationale.trim(),
        note: note.trim() || null,
      });
      onDone();
    } catch (e) {
      setErr(errMsg(e, "could not save score"));
      setBusy(false);
    }
  }

  return (
    <div className="rationale" style={{ marginTop: "0.3rem" }}>
      <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
        <input
          className="input"
          style={{ width: "5rem" }}
          type="number"
          step="0.1"
          aria-label={`human score for ${dimension}`}
          value={score}
          onChange={(e) => setScore(e.target.value)}
          disabled={busy}
        />
        <input
          className="input"
          style={{ minWidth: "10rem", flex: 1 }}
          placeholder="rationale (optional)"
          aria-label="override rationale"
          value={rationale}
          onChange={(e) => setRationale(e.target.value)}
          disabled={busy}
          maxLength={10_000}
        />
      </div>
      <input
        className="input"
        style={{ width: "100%", marginTop: "0.3rem" }}
        placeholder="note — why the override (optional)"
        aria-label="override note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        disabled={busy}
        maxLength={2000}
      />
      <div className="row" style={{ gap: "0.4rem", marginTop: "0.3rem" }}>
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy || !valid}
          onClick={() => void save()}
        >
          save human score
        </button>
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          disabled={busy}
          onClick={onCancel}
        >
          cancel
        </button>
      </div>
      {err ? <ErrorNote>{err}</ErrorNote> : null}
    </div>
  );
}

/** PR29 — blind A/B votes roll-up: per-sandbox W/L/T + win rate, plus the
 * judge-vs-human agreement rate over comparable votes. */
function VotesCard({
  votes,
  label,
}: {
  votes: VotesSummary;
  label: (sandboxId: string) => string;
}) {
  const rows = Object.entries(votes.by_sandbox).sort(
    (a, b) => (b[1].wins + b[1].losses / 2) - (a[1].wins + a[1].losses / 2),
  );
  return (
    <Card title="Human votes" className="card--flush">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Sandbox</th>
              <th>Wins</th>
              <th>Losses</th>
              <th>Ties</th>
              <th>Win rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([id, st]) => (
              <tr key={id}>
                <td style={{ fontSize: "0.82rem" }}>{label(id)}</td>
                <td className="num">{st.wins}</td>
                <td className="num">{st.losses}</td>
                <td className="num">{st.ties}</td>
                <td className="num">
                  {st.win_rate != null ? `${Math.round(st.win_rate * 100)}%` : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="faint" style={{ fontSize: "0.72rem", margin: "0.5rem 0 0" }}>
        {votes.total} merged vote{votes.total === 1 ? "" : "s"}
        {votes.agreement_rate != null ? (
          <>
            {" · "}judge agreement {Math.round(votes.agreement_rate * 100)}%
            {" "}({votes.agreed}/{votes.compared} comparable — votes where both
            sides carry a judge mean on the voted dimension)
          </>
        ) : (
          " · judge agreement n/a — no vote yet compares two judge-scored cells"
        )}
      </p>
    </Card>
  );
}

/** PR26 — deterministic suite checker status → badge tone + glyph. */
function checkTone(
  status: string,
): { tone: "green" | "red" | "amber" | "gray"; glyph: string } {
  switch (status) {
    case "pass":
      return { tone: "green", glyph: "✓" };
    case "fail":
      return { tone: "red", glyph: "✗" };
    case "skipped":
      return { tone: "gray", glyph: "⊘" };
    default:
      return { tone: "amber", glyph: "!" };
  }
}

/** One checker_results row — ✓/✗/⊘/! glyph + check type + detail. */
function CheckerBadge({ c }: { c: CheckerResult }) {
  const { tone, glyph } = checkTone(c.status);
  return (
    <Badge
      tone={tone}
      title={`${c.check} ${JSON.stringify(c.spec)}${c.detail ? ` — ${c.detail}` : ""}`}
    >
      {glyph} {c.check}
      {c.detail ? (
        <span className="faint" style={{ marginLeft: "0.3rem" }}>
          {c.detail.length > 60 ? `${c.detail.slice(0, 60)}…` : c.detail}
        </span>
      ) : null}
    </Badge>
  );
}

/** PR26 — per-sandbox deterministic checker card row (suite-fanned runs). */
function CheckerRow({ sb }: { sb: SandboxResult }) {
  const results = sb.checker_results ?? [];
  const s = sb.suite ?? null;
  if (results.length === 0 && !s) return null;
  return (
    <tr>
      <td className="num" title={sb.sandbox_id}>
        {shortId(sb.sandbox_id)}
        {sb.name ? (
          <div className="faint" style={{ fontSize: "0.7rem" }}>
            {sb.name}
          </div>
        ) : null}
      </td>
      <td className="num">
        {s ? (
          <>
            <Badge tone={s.passed === s.total && s.total > 0 ? "green" : s.failed > 0 ? "red" : "gray"}>
              {s.passed}/{s.total}
            </Badge>
            <div className="faint" style={{ fontSize: "0.68rem" }}>
              {s.pass_rate != null ? `${Math.round(s.pass_rate * 100)}% · ` : ""}
              ⊘{s.skipped} !{s.errors}
            </div>
          </>
        ) : (
          <span className="faint">—</span>
        )}
      </td>
      <td className="num">
        {s?.suite_pass != null ? (
          <span
            className={`score-value score-value--${scoreTone(s.suite_pass)}`}
            title="suite_pass score row — checker pass rate on the 0–10 scale"
          >
            {s.suite_pass}
          </span>
        ) : (
          <span className="score-na">—</span>
        )}
      </td>
      <td>
        <div className="chip-row">
          {results.map((c, i) => (
            <CheckerBadge key={i} c={c} />
          ))}
        </div>
      </td>
    </tr>
  );
}

/** Synthesize SandboxResult[] from per-sandbox ScoreOut rows. */
async function fetchResultsViaScores(run: RunOut): Promise<RunResults> {
  const sandboxes: SandboxResult[] = [];
  for (const sb of run.sandboxes) {
    const scores = await getSandboxScores(sb.id);
    const dimensions: Record<string, DimensionScore> = {};
    let overall: DimensionScore | null = null;
    let rubricId: string | null = null;
    let rubricVersion: number | null = null;
    for (const sc of scores) {
      rubricId = sc.rubric_id ?? rubricId;
      rubricVersion = sc.rubric_version ?? rubricVersion;
      const entry = { score: sc.score, rationale: sc.rationale ?? "" };
      if (sc.dimension === "overall") overall = entry;
      else dimensions[sc.dimension] = entry;
    }
    sandboxes.push({
      trial_index: (sb.harness_config?.trial_index as number | undefined) ?? null,
      sandbox_id: sb.id,
      harness_config: sb.harness_config ?? {},
      name: sb.name ?? null,
      model:
        String(sb.harness_config?.model ?? "").trim() || run.model_name,
      status: sb.status,
      terminal_reason: sb.terminal_reason,
      artifact_path: sb.artifact_path,
      rubric_id: rubricId,
      rubric_version: rubricVersion,
      dimensions,
      overall,
    });
  }
  return {
    run_id: run.id,
    status: run.status,
    model_name: run.model_name,
    models: runModels(
      run.model_name,
      run.config?.models,
      run.config?.harness_configs,
    ),
    evaluator_model: run.config?.evaluator_model ?? null,
    same_model_eval: run.same_model_eval ?? null,
    trials: run.trials ?? (run.config?.trials as number | undefined) ?? 1,
    sandboxes,
  };
}

export default function ResultsClient({ runId }: { runId: string }) {
  const router = useRouter();
  const [runData, setRunData] = useState<RunOut | null>(null);
  const [loadedRunId, setLoadedRunId] = useState<string | null>(null);
  const [results, setResults] = useState<RunResults | null>(null);
  const [loadedResultsId, setLoadedResultsId] = useState<string | null>(null);
  // Set once a refresh attempt for this runId completes (success or failure)
  // — drives the loading state without setState-in-effect.
  const [attemptedId, setAttemptedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // PR34: sandbox_id whose artifact files the browser modal is showing.
  const [browseFor, setBrowseFor] = useState<string | null>(null);
  // PR5: pinned rubric version for the score matrix — null = newest-wins.
  // Scoped to runId like the other loaded state (no remount between runs).
  const [versionSel, setVersionSel] = useState<{ id: string; v: number | null }>({
    id: runId,
    v: null,
  });
  const selectedVersion = versionSel.id === runId ? versionSel.v : null;
  // `eval_scored` checkpoint events — source of the per-sandbox judge-mode
  // badge when the results payload doesn't carry `eval_mode` yet.
  const [scoredEvents, setScoredEvents] = useState<EventOut[]>([]);
  // PR31 — `matrix` (per-sandbox columns) vs `grid` (config × model
  // heatmap + winner card). Default stays the matrix every earlier
  // release shipped.
  const [view, setView] = useState<"matrix" | "grid">("matrix");
  // PR21 — rubric dims (weight + score scale) for the pinned version when it
  // isn't the latest rubric on the run record; keyed to runId+version like
  // `versionSel` so cross-run navigation can't reuse stale dims.
  const [pinnedDims, setPinnedDims] = useState<{
    run: string;
    v: number;
    dims: RubricDimension[];
  } | null>(null);

  // Scope loaded data to the current runId — survives client-side navigation
  // between /runs/A/results and /runs/B/results without a remount.
  const run = loadedRunId === runId ? runData : null;
  const currentResults = loadedResultsId === runId ? results : null;
  const loading = attemptedId !== runId;

  const refresh = useCallback(
    async (silent = true, version: number | null = selectedVersion) => {
      try {
        // Run detail gives task/status context; results gives the matrix.
        const [r, res] = await Promise.allSettled([
          getRun(runId),
          getRunResults(runId, version ?? undefined),
        ]);
        if (r.status === "fulfilled") {
          setRunData(r.value);
          setLoadedRunId(runId);
        } else if (!silent) {
          setError(errMsg(r.reason, "Run not found."));
        }

        if (res.status === "fulfilled") {
          setResults(res.value);
          setLoadedResultsId(runId);
          setUnavailable(null);
        } else {
          const resErr = res.reason;
          if (resErr instanceof ApiError && resErr.status === 404 && r.status === "fulfilled") {
            // Results endpoint not deployed yet — try per-sandbox scores.
            try {
              const synthesized = await fetchResultsViaScores(r.value);
              setResults(synthesized);
              setLoadedResultsId(runId);
              setUnavailable(null);
            } catch {
              setResults(null);
              setUnavailable(
                "Results endpoint unavailable (404) and per-sandbox scores could not be loaded either.",
              );
            }
          } else {
            setResults(null);
            setUnavailable(
              resErr instanceof ApiError
                ? `Results unavailable: ${resErr.detail}`
                : "Results unavailable — the evaluator backend may still be rolling out.",
            );
          }
        }
        setAttemptedId(runId);
        // Clear a stale error only when the run fetch itself succeeded —
        // a rejected run fetch sets `error` above and it should persist.
        if (r.status === "fulfilled") setError(null);
        return true;
      } catch (err) {
        setAttemptedId(runId);
        if (!silent) setError(errMsg(err, "Failed to load results."));
        return false;
      }
    },
    [runId, selectedVersion],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Defer to a microtask: state updates then land in async context
      // (react-hooks/set-state-in-effect forbids sync setState in effects).
      await Promise.resolve();
      if (!cancelled) await refresh(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [runId, refresh]);

  const status = currentResults?.status ?? run?.status ?? "";
  useEffect(() => {
    if (!status || TERMINAL_RUN_STATUSES.includes(status)) return;
    const t = setInterval(() => refresh(true), POLL_MS);
    return () => clearInterval(t);
  }, [status, refresh]);

  // Judge-mode badges: pull checkpoint events once results exist; re-pull
  // while evaluating so `eval_scored` lands without a reload. One query
  // total (type=checkpoint is a small stream), not per-sandbox.
  useEffect(() => {
    if (!["evaluating", "done", "failed"].includes(status)) return;
    let cancelled = false;
    const load = async () => {
      try {
        const evs = await listEvents(runId, { type: "checkpoint", limit: 1000 });
        if (!cancelled) setScoredEvents(evs.filter((e) => evalScoredMode(e)));
      } catch {
        /* events endpoint down — mode badges just don't render */
      }
    };
    void load();
    if (status !== "evaluating") {
      return () => {
        cancelled = true;
      };
    }
    const t = setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [runId, status]);

  /** sandbox_id → judge mode. `sb.eval_mode` (new results field) wins;
   * else the latest `eval_scored` checkpoint — preferring the pinned rubric
   * version's pass when a version is selected. */
  const modeBySandbox = useMemo(() => {
    const pinned =
      selectedVersion != null
        ? scoredEvents.filter((e) => evalScoredVersion(e) === selectedVersion)
        : scoredEvents;
    const pool = pinned.length ? pinned : scoredEvents;
    const m = new Map<string, string>();
    for (const e of pool) {
      // ascending event id → the latest scoring pass wins per sandbox
      if (e.sandbox_id) m.set(e.sandbox_id, evalScoredMode(e)!);
    }
    return m;
  }, [scoredEvents, selectedVersion]);

  /** sandbox_id → evidence-ceiling badge, from the same scoring pass. With a
   * judge panel the strictest pass is shown (all passes read one report). */
  const capBySandbox = useMemo(() => {
    const pinned =
      selectedVersion != null
        ? scoredEvents.filter((e) => evalScoredVersion(e) === selectedVersion)
        : scoredEvents;
    const pool = pinned.length ? pinned : scoredEvents;
    const m = new Map<string, JudgeBadge>();
    for (const e of pool) {
      if (!e.sandbox_id) continue;
      const b = capBadge(evalScoredCap(e));
      if (b) m.set(e.sandbox_id, b);
      else m.delete(e.sandbox_id);
    }
    return m;
  }, [scoredEvents, selectedVersion]);

  // Weighted totals need the rubric dims the displayed scores were judged
  // under: the latest rubric (run.rubric) normally; a pinned older version
  // fetches its immutable content once (results.rubric_versions gives the id).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      // Deferred setState — react-hooks/set-state-in-effect lint.
      await Promise.resolve();
      if (cancelled) return;
      const latest = run?.rubric ?? null;
      if (
        selectedVersion == null ||
        latest?.version === selectedVersion ||
        (pinnedDims?.run === runId && pinnedDims.v === selectedVersion)
      ) {
        return;
      }
      const ver = currentResults?.rubric_versions?.find(
        (x) => x.version === selectedVersion,
      );
      const apply = (dims: RubricDimension[]) => {
        if (!cancelled) setPinnedDims({ run: runId, v: selectedVersion, dims });
      };
      if (!ver) {
        apply([]);
        return;
      }
      try {
        const r = await getRubricVersion(ver.id);
        apply(r.content?.dimensions ?? []);
      } catch {
        apply([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [run, currentResults, selectedVersion, pinnedDims, runId]);

  /** Rubric dims for weighting — pinned version's own content when it
   * applies (falls back to the latest rubric while that fetch is in
   * flight); empty → every dim defaults to weight 1 on 0–10. */
  const specDims = useMemo(() => {
    const latest = run?.rubric;
    if (selectedVersion == null || latest?.version === selectedVersion) {
      return latest?.content?.dimensions ?? [];
    }
    if (pinnedDims?.run === runId && pinnedDims.v === selectedVersion) {
      return pinnedDims.dims;
    }
    return latest?.content?.dimensions ?? [];
  }, [run, pinnedDims, selectedVersion, runId]);

  const specMap = useMemo(() => dimensionSpecMap(specDims), [specDims]);

  /** Resubmit — stage this run's spec and open /submit prefilled. */
  function resubmit() {
    if (!run) return;
    stageResubmit(specFromRun(run));
    router.push("/submit");
  }

  function selectVersion(v: number | null) {
    setVersionSel({ id: runId, v });
    // refresh's identity changes with selectedVersion → the mount effect
    // refetches the matrix at the new pin.
  }

  const sandboxes = useMemo(() => currentResults?.sandboxes ?? [], [currentResults]);

  // PR27: group each config × model cell's trials — identical configs
  // (harness_config minus trial_index) share one matrix column showing
  // mean ± sd (n); the per-trial detail expands inside each cell.
  const trialGroups = useMemo(() => groupByCell(sandboxes), [sandboxes]);
  const hasTrials = useMemo(
    () =>
      trialGroups.some((g) => g.items.length > 1) ||
      (currentResults?.trials ?? 1) > 1 ||
      sandboxes.some((sb) => trialIndex(sb) > 1),
    [trialGroups, currentResults, sandboxes],
  );
  const [groupsOpen, setGroupsOpen] = useState<Set<string>>(new Set());
  // PR29: cell the inline human-override form is open on (null = closed).
  const [humanEdit, setHumanEdit] = useState<{
    sb: string;
    dim: string;
  } | null>(null);

  const dimensionKeys = useMemo(() => {
    const set = new Set<string>();
    for (const sb of sandboxes) {
      for (const d of Object.keys(sb.dimensions ?? {})) set.add(d);
    }
    return dimensionOrder([...set]);
  }, [sandboxes]);

  /** PR21 — per-sandbox weighted, scale-normalised dimension total for the
   * matrix totals row: Σ ((score − min)/(max − min)) × weight over Σ weight,
   * rescaled to 0–10 ({@link weightedDimTotal}). Honors the rubric's `weight`
   * + `min_score`/`max_score` instead of the old raw Σ that ignored both.
   * Distinct from `overall` (judge-reported aggregate); the max gets the
   * "leader" highlight so the winner is visible at a glance. */
  const dimTotals = useMemo(() => {
    const m = new Map<string, { total: number; scored: number }>();
    for (const sb of sandboxes) {
      m.set(
        sb.sandbox_id,
        weightedDimTotal(sb.dimensions, dimensionKeys, specMap),
      );
    }
    return m;
  }, [sandboxes, dimensionKeys, specMap]);
  const maxTotal = useMemo(
    () =>
      Math.max(
        0,
        ...[...dimTotals.values()]
          .filter((t) => t.scored > 0)
          .map((t) => t.total),
      ),
    [dimTotals],
  );

  /** PR14 — group sandboxes by participant model for the compare-by-model
   * card: sandbox count, mean judge `overall`, mean weighted total. */
  const modelGroups = useMemo(() => {
    const map = new Map<string, SandboxResult[]>();
    for (const sb of sandboxes) {
      const m = sb.model || run?.model_name || "?";
      const list = map.get(m);
      if (list) list.push(sb);
      else map.set(m, [sb]);
    }
    return [...map.entries()].map(([model, sbs]) => {
      const overalls = sbs.map((s) => s.overall?.score);
      const totals = sbs
        .map((s) => dimTotals.get(s.sandbox_id))
        .filter(
          (t): t is { total: number; scored: number } => !!t && t.scored > 0,
        );
      return {
        model,
        count: sbs.length,
        // PR27: mean overall ±sd — a model's ranking now reports variance
        // across its cells/trials, not a bare mean.
        overall: meanSd(overalls),
        meanTotal:
          totals.length > 0
            ? totals.reduce((a, t) => a + t.total, 0) / totals.length
            : null,
      };
    });
  }, [sandboxes, dimTotals, run]);

  function toggleCell(sbId: string, dim: string) {
    const key = `${sbId}::${dim}`;
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleGroup(cellKey: string) {
    setGroupsOpen((prev) => {
      const next = new Set(prev);
      if (next.has(cellKey)) next.delete(cellKey);
      else next.add(cellKey);
      return next;
    });
  }

  function scoreCell(
    sb: SandboxResult,
    dim: string,
    entry: DimensionScore | null | undefined,
  ): React.ReactNode {
    if (!entry) {
      return <span className="score-na">—</span>;
    }
    const key = `${sb.sandbox_id}::${dim}`;
    const open = expanded.has(key);
    const hasRationale = !!entry.rationale || (entry.judges?.length ?? 0) > 1;
    const editing =
      humanEdit?.sb === sb.sandbox_id && humanEdit.dim === dim;
    return (
      <div>
        <span className={`score-value score-value--${scoreTone(entry.score)}`}>
          {entry.score}
        </span>
        {sourceBadges(entry)}
        <button
          type="button"
          className="btn btn--sm btn--ghost"
          style={{ marginLeft: "0.2rem", padding: "0 0.25rem" }}
          onClick={() =>
            setHumanEdit(editing ? null : { sb: sb.sandbox_id, dim })
          }
          title="Set a human override score for this cell (wins over the judge mean)"
        >
          ✎
        </button>
        {editing ? (
          <HumanScoreForm
            sandboxId={sb.sandbox_id}
            dimension={dim}
            initialScore={entry.score}
            onDone={() => {
              setHumanEdit(null);
              void refresh(true);
            }}
            onCancel={() => setHumanEdit(null)}
          />
        ) : null}
        {hasRationale ? (
          <div className="score-expand">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => toggleCell(sb.sandbox_id, dim)}
              title={open ? "hide rationale" : "show rationale + per-judge verdicts"}
            >
              {open ? "▾ why" : "▸ why"}
            </button>
            {open ? (
              <div className="rationale">
                {entry.rationale}
                {entry.source === "human" && entry.judges?.length ? (
                  <div className="dim-desc" style={{ marginTop: "0.2rem" }}>
                    judges said:
                  </div>
                ) : null}
                {judgesBreakdown(entry)}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  /** PR27 — the trials of one cell, ordered by trial_index for display. */
  function orderedTrials(g: TrialGroup<SandboxResult>): SandboxResult[] {
    return [...g.items].sort((a, b) => trialIndex(a) - trialIndex(b));
  }

  /** PR27 — one trial group's aggregate score cell: mean ± sd (n) on the
   * score-value styling; expanding the group's header reveals every
   * trial's own score (+status +rationale) below it. */
  function groupScoreCell(
    g: TrialGroup<SandboxResult>,
    dim: string,
    pick: (sb: SandboxResult) => DimensionScore | null | undefined,
  ): React.ReactNode {
    const open = groupsOpen.has(g.key);
    const ordered = orderedTrials(g);
    const ms = meanSd(ordered.map((sb) => pick(sb)?.score));
    return (
      <div>
        {ms.mean !== null ? (
          <span className={`score-value score-value--${scoreTone(ms.mean)}`}>
            {fmtMeanSd(ms)}
          </span>
        ) : (
          <span className="score-na">—</span>
        )}
        {open ? (
          <div className="trial-list">
            {ordered.map((sb) => (
              <div key={sb.sandbox_id} className="trial-list__row">
                <span className="mono faint">t{trialIndex(sb)}</span>
                {sb.status !== "done" ? (
                  <Badge tone={statusTone(sb.status)}>{sb.status}</Badge>
                ) : null}
                {scoreCell(sb, dim, pick(sb))}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  /** PR27 — the totals row's aggregate cell: mean ± sd of the per-trial
   * weighted totals, leader highlight on the best group mean. */
  function groupTotalCell(
    g: TrialGroup<SandboxResult>,
    maxGroupMean: number,
  ): React.ReactNode {
    const open = groupsOpen.has(g.key);
    const ordered = orderedTrials(g);
    const ms = meanSd(
      ordered.map((sb) => {
        const t = dimTotals.get(sb.sandbox_id);
        return t && t.scored > 0 ? t.total : null;
      }),
    );
    const isLeader = ms.mean !== null && ms.mean === maxGroupMean;
    return (
      <div>
        {ms.mean !== null ? (
          <>
            <span className="score-value">{fmtMeanSd(ms)}</span>
            <div className={`dim-desc${isLeader ? " dim-desc--leader" : ""}`}>
              {ms.n}/{g.items.length} trials{isLeader ? " · leader" : ""}
            </div>
          </>
        ) : (
          <span className="score-na">—</span>
        )}
        {open ? (
          <div className="trial-list">
            {ordered.map((sb) => {
              const t = dimTotals.get(sb.sandbox_id);
              return (
                <div key={sb.sandbox_id} className="trial-list__row">
                  <span className="mono faint">t{trialIndex(sb)}</span>
                  {t && t.scored > 0 ? (
                    <span className="score-value">
                      {Math.round(t.total * 10) / 10}
                    </span>
                  ) : (
                    <span className="score-na">—</span>
                  )}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  /** PR27 — the grouped matrix header for one config × model cell: the
   * shared config label (trial suffix stripped), a per-trial status
   * rollup, and the expander that reveals each trial's scores inline. */
  function groupHeader(g: TrialGroup<SandboxResult>): React.ReactNode {
    const first = g.items[0];
    const n = g.items.length;
    const open = groupsOpen.has(g.key);
    const ordered = orderedTrials(g);
    const statuses = new Map<string, number>();
    for (const sb of g.items) {
      statuses.set(sb.status, (statuses.get(sb.status) ?? 0) + 1);
    }
    const evalFails = g.items.filter((sb) => sb.eval_error).length;
    const emptyWs = g.items.filter((sb) => sb.empty_workspace).length;
    return (
      <th key={g.key}>
        <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => toggleGroup(g.key)}
            title={open ? "hide per-trial scores" : "show per-trial scores"}
          >
            {open ? "▾" : "▸"} {n} trial{n === 1 ? "" : "s"}
          </button>
          {[...statuses.entries()].map(([s, count]) => (
            <Badge key={s} tone={statusTone(s)}>
              {count > 1 ? `${count}× ` : ""}
              {s}
            </Badge>
          ))}
        </div>
        {typeof first?.harness_config?.name === "string" &&
        first.harness_config.name.trim() ? (
          <div className="dim-name" title={first?.name ?? undefined}>
            {stripTrialSuffix(first?.name)}
          </div>
        ) : null}
        <div className="dim-desc">{harnessConfigLabel(first?.harness_config)}</div>
        {evalFails > 0 ? (
          <div className="dim-desc">
            <Badge tone="red">{evalFails} eval failed</Badge>
          </div>
        ) : null}
        {emptyWs > 0 ? (
          <div className="dim-desc">
            <Badge
              tone="amber"
              title="Some trials finished with an empty workspace"
            >
              {emptyWs} empty workspace
            </Badge>
          </div>
        ) : null}
        {open ? (
          <div className="dim-desc" style={{ marginTop: "0.3rem" }}>
            {ordered.map((sb) => (
              <div key={sb.sandbox_id}>
                <Link
                  href={`/runs/${runId}/timeline?sandbox=${sb.sandbox_id}`}
                  className="mono"
                  title={sb.sandbox_id}
                >
                  t{trialIndex(sb)} · {shortId(sb.sandbox_id)}
                </Link>
              </div>
            ))}
          </div>
        ) : null}
      </th>
    );
  }

  // ---- render ------------------------------------------------------------

  if (loading && !currentResults && !run) {
    return (
      <main className="container">
        <Loading label="Loading results…" />
      </main>
    );
  }

  if (error && !currentResults && !run) {
    return (
      <main className="container container--narrow">
        <ErrorNote title="Could not load results">{error}</ErrorNote>
        <p style={{ marginTop: "1rem" }}>
          <Link href={`/runs/${runId}`} className="btn btn--sm">
            ← Back to run
          </Link>
        </p>
      </main>
    );
  }

  const modelName = currentResults?.model_name ?? run?.model_name ?? "?";
  const evaluatorModel =
    currentResults?.evaluator_model ??
    run?.config?.evaluator_model ??
    run?.model_name ??
    currentResults?.model_name ??
    null;
  const sameModel = currentResults?.same_model_eval ?? run?.same_model_eval ?? null;
  // PR14: full participant-model set for the header note.
  const participantModels =
    currentResults?.models ??
    runModels(modelName, run?.config?.models, run?.config?.harness_configs);

  return (
    <main className="container">
      <div className="page-header">
        <div>
          <span className="kicker"><b>04</b> — score matrix · artifacts</span>
          <div className="row" style={{ marginBottom: "0.3rem" }}>
            <h1>Results</h1>
            <span className="mono faint" title={runId}>
              {shortId(runId, 13)}…
            </span>
            {status ? <Badge tone={statusTone(status)}>{status}</Badge> : null}
            {run?.suite_ref ? (
              <Badge tone="violet" title={`Suite task #${run.suite_index ?? "?"} in ${run.suite_ref}`}>
                suite {run.suite_ref}
              </Badge>
            ) : null}
          </div>
          <p className="subtitle">
            <Link href={`/runs/${runId}`}>← run detail</Link>
            {" · "}
            <Link href={`/runs/${runId}/timeline`}>timeline</Link>
            {" · "}
            <Link href={`/runs/${runId}/analysis`}>analysis</Link>
            {run?.suite_run_id ? (
              <>
                {" · "}
                <Link href={`/suite-runs/${run.suite_run_id}`}>suite batch</Link>
              </>
            ) : null}
            {run?.task_prompt ? <> · {run.task_prompt.slice(0, 80)}{run.task_prompt.length > 80 ? "…" : ""}</> : null}
          </p>
        </div>
        <div className="row" style={{ gap: "0.4rem", flexWrap: "wrap" }}>
          {run && isTerminal(status) ? (
            <button
              type="button"
              className="btn btn--sm"
              onClick={resubmit}
              title="Open the submit form prefilled with this run's spec"
            >
              ↻ Resubmit
            </button>
          ) : null}
          {/* PR35 — export downloads (json/csv) + share-link mint/revoke.
           * `key` remounts per run — the minted-link state is run-scoped
           * (this client survives /runs/A → /runs/B nav unmounted). */}
          <ExportButtons
            key={runId}
            runId={runId}
            shareUrl={run?.share_url ?? null}
          />
        </div>
      </div>

      <div className="stack">
        {sameModel === true ? (
          <WarnNote>
            <strong>Same-model evaluation:</strong> at least one configured judge
            also runs as a participant. Treat scores from those matchups as
            indicative, not independent.
          </WarnNote>
        ) : evaluatorModel ? (
          <InfoNote>
            Evaluator: <code>{evaluatorModel}</code> · participants:{" "}
            <code>{participantModels.join(", ") || modelName}</code>
          </InfoNote>
        ) : null}

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {unavailable ? <InfoNote>{unavailable}</InfoNote> : null}

        {currentResults ? (
          <Card title="Re-score &amp; rubric versions">
            <RescoreControls
              runId={runId}
              results={currentResults}
              latestRubric={run?.rubric ?? null}
              selectedVersion={selectedVersion}
              onSelectVersion={selectVersion}
              onChanged={() => void refresh(true)}
            />
          </Card>
        ) : null}

        {sandboxes.length === 0 ? (
          <Card>
            <EmptyState>
              {currentResults
                ? "No sandboxes in this run yet — results appear after evaluation."
                : "No results available yet."}
            </EmptyState>
          </Card>
        ) : (
          <>
            <Card
              title="Score matrix"
              className="card--flush"
              actions={
                <div className="seg" role="tablist" aria-label="Results view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "matrix"}
                    className={`seg__btn${view === "matrix" ? " seg__btn--active" : ""}`}
                    onClick={() => setView("matrix")}
                  >
                    matrix
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === "grid"}
                    className={`seg__btn${view === "grid" ? " seg__btn--active" : ""}`}
                    onClick={() => setView("grid")}
                  >
                    grid
                  </button>
                </div>
              }
            >
              {view === "grid" ? (
                // PR31 — config × model heatmap + winner card. Same data,
                // folded per config row × model column; weighted totals
                // reuse the matrix's specMap/dimensionKeys.
                <GridView
                  runId={runId}
                  sandboxes={sandboxes}
                  models={participantModels}
                  dimensionKeys={dimensionKeys}
                  specMap={specMap}
                />
              ) : (
              <div className="matrix-wrap">
                {hasTrials ? (
                  <table className="matrix">
                    <thead>
                      <tr>
                        <th style={{ minWidth: "200px" }}>Dimension</th>
                        {trialGroups.map((g) => groupHeader(g))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="row-overall">
                        <td>
                          <div className="dim-name">overall</div>
                          <div className="dim-desc">
                            judge-reported aggregate · mean ±sd (n)
                          </div>
                        </td>
                        {trialGroups.map((g) => (
                          <td key={g.key} className="score-cell">
                            {groupScoreCell(g, "overall", (sb) => sb.overall)}
                          </td>
                        ))}
                      </tr>
                      {dimensionKeys.map((dim) => (
                        <tr key={dim}>
                          <td>
                            <div className="dim-name">{dim}</div>
                          </td>
                          {trialGroups.map((g) => (
                            <td key={g.key} className="score-cell">
                              {groupScoreCell(g, dim, (sb) => sb.dimensions?.[dim])}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {dimensionKeys.length > 0 ? (
                        <tr className="row-total">
                          <td>
                            <div className="dim-name">total</div>
                            <div className="dim-desc">
                              weighted · mean of trials ±sd · 0–10
                            </div>
                          </td>
                          {trialGroups.map((g) => {
                            const maxGroupMean = Math.max(
                              0,
                              ...trialGroups.map((g2) => {
                                const ms = meanSd(
                                  g2.items.map((sb) => {
                                    const t = dimTotals.get(sb.sandbox_id);
                                    return t && t.scored > 0 ? t.total : null;
                                  }),
                                );
                                return ms.mean ?? 0;
                              }),
                            );
                            return (
                              <td key={g.key} className="score-cell">
                                {groupTotalCell(g, maxGroupMean)}
                              </td>
                            );
                          })}
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                ) : (
                <table className="matrix">
                  <thead>
                    <tr>
                      <th style={{ minWidth: "200px" }}>Dimension</th>
                      {sandboxes.map((sb) => (
                        <th key={sb.sandbox_id}>
                          <div className="row" style={{ gap: "0.4rem" }}>
                            <Link
                              href={`/runs/${runId}/timeline?sandbox=${sb.sandbox_id}`}
                              className="mono"
                              title={sb.sandbox_id}
                            >
                              {shortId(sb.sandbox_id)}
                            </Link>
                            <Badge tone={statusTone(sb.status)}>{sb.status}</Badge>
                          </div>
                          {sb.name ? (
                            <div className="dim-name" title={sb.name}>
                              {sb.name}
                            </div>
                          ) : null}
                          <div className="dim-desc">
                            {harnessConfigLabel(sb.harness_config)}
                          </div>
                          {sb.terminal_reason ? (
                            <div className="dim-desc">
                              <Badge tone={statusTone(sb.terminal_reason)}>{sb.terminal_reason}</Badge>
                            </div>
                          ) : null}
                          {sb.eval_error ? (
                            <div className="dim-desc">
                              <Badge tone="red" title={sb.eval_error}>
                                eval failed
                              </Badge>
                            </div>
                          ) : null}
                          {sb.empty_workspace ? (
                            <div className="dim-desc">
                              <Badge
                                tone="amber"
                                title="The snapshot workspace was empty — the agent wrote nothing to score"
                              >
                                empty workspace
                              </Badge>
                            </div>
                          ) : null}
                          {(() => {
                            const mode = sb.eval_mode ?? modeBySandbox.get(sb.sandbox_id) ?? null;
                            if (!mode) return null;
                            const b = modeBadge(mode);
                            return (
                              <div className="dim-desc">
                                <Badge tone={b.tone} title={b.title}>
                                  {b.label}
                                </Badge>
                                {b.note ? <div className="judge-note">{b.note}</div> : null}
                              </div>
                            );
                          })()}
                          {(() => {
                            const b = capBySandbox.get(sb.sandbox_id);
                            if (!b) return null;
                            return (
                              <div className="dim-desc">
                                <Badge tone={b.tone} title={b.title}>
                                  {b.label}
                                </Badge>
                                <div className="judge-note">{b.note}</div>
                              </div>
                            );
                          })()}
                          {sb.rubric_version != null ? (
                            <div className="dim-desc">judged: rubric v{sb.rubric_version}</div>
                          ) : null}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="row-overall">
                      <td>
                        <div className="dim-name">overall</div>
                        <div className="dim-desc">judge-reported aggregate</div>
                      </td>
                      {sandboxes.map((sb) => (
                        <td key={sb.sandbox_id} className="score-cell">
                          {sb.overall
                            ? scoreCell(sb, "overall", sb.overall)
                            : <span className="score-na">—</span>}
                        </td>
                      ))}
                    </tr>
                    {dimensionKeys.map((dim) => (
                      <tr key={dim}>
                        <td>
                          <div className="dim-name">{dim}</div>
                        </td>
                        {sandboxes.map((sb) => (
                          <td key={sb.sandbox_id} className="score-cell">
                            {scoreCell(sb, dim, sb.dimensions?.[dim] ?? null)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {dimensionKeys.length > 0 ? (
                      <tr className="row-total">
                        <td>
                          <div className="dim-name">total</div>
                          <div className="dim-desc">
                            weighted · score/max × weight · 0–10
                          </div>
                        </td>
                        {sandboxes.map((sb) => {
                          const t = dimTotals.get(sb.sandbox_id);
                          const isLeader =
                            !!t && t.scored > 0 && t.total === maxTotal;
                          return (
                            <td
                              key={sb.sandbox_id}
                              className={`score-cell${isLeader ? " score-cell--leader" : ""}`}
                            >
                              {t && t.scored > 0 ? (
                                <>
                                  <span className="score-value">
                                    {Math.round(t.total * 10) / 10}
                                  </span>
                                  <div
                                    className={`dim-desc${isLeader ? " dim-desc--leader" : ""}`}
                                  >
                                    {t.scored}/{dimensionKeys.length} dims
                                    {isLeader ? " · leader" : ""}
                                  </div>
                                </>
                              ) : (
                                <span className="score-na">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ) : null}
                  </tbody>
                </table>
                )}
              </div>
              )}
            </Card>

            {sandboxes.some((sb) => sb.model_checks?.length) ? (
              <Card title="Model grading checks" className="card--flush">
                <p className="card-note faint">
                  Pass/fail checks measured on each cell&apos;s raw output. They are
                  separate from the judge&apos;s rubric scores above, which the judge
                  assigns without seeing these results — so a check can fail
                  while a related dimension scores high.
                </p>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Cell</th><th>Check</th><th>Result</th><th>Reason</th></tr>
                    </thead>
                    <tbody>
                      {sandboxes.flatMap((sb) => (sb.model_checks ?? []).map((check, index) => (
                        <tr key={`${sb.sandbox_id}-${index}`}>
                          <td title={sb.sandbox_id}>
                            {sb.name ?? shortId(sb.sandbox_id)}
                            <div className="faint">{sb.model}</div>
                          </td>
                          <td>
                            {typeof check.spec.name === "string" ? check.spec.name : check.check}
                            <div className="faint"><code>{check.check}</code></div>
                          </td>
                          <td><Badge tone={check.passed ? "green" : "red"}>{check.passed ? "Pass" : "Fail"}</Badge></td>
                          <td>{check.detail}</td>
                        </tr>
                      )))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            {sandboxes.some(
              (sb) => (sb.checker_results?.length ?? 0) > 0 || sb.suite,
            ) ? (
              <Card title="Deterministic checks" className="card--flush">
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Sandbox</th>
                        <th>Pass</th>
                        <th>suite_pass</th>
                        <th>Checks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sandboxes.map((sb) => (
                        <CheckerRow key={sb.sandbox_id} sb={sb} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="faint" style={{ fontSize: "0.72rem", margin: "0.5rem 0 0" }}>
                  Objective outcomes from the suite&apos;s deterministic checkers
                  — pass/fail/skipped/error measured post-artifact, kept beside
                  (never folded into) judge scores except the explicit{" "}
                  <code>suite_pass</code> row.
                </p>
              </Card>
            ) : null}

            {currentResults ? (
              <Card title="Blind A/B review">
                <PairReview
                  runId={runId}
                  onVoted={() => void refresh(true)}
                />
              </Card>
            ) : null}

            {currentResults?.votes ? (
              <VotesCard
                votes={currentResults.votes}
                label={(id) => {
                  const sb = sandboxes.find((s) => s.sandbox_id === id);
                  return sb
                    ? `${sb.name ?? harnessConfigLabel(sb.harness_config)} · ${shortId(id)}`
                    : shortId(id);
                }}
              />
            ) : null}

            {modelGroups.length > 1 ? (
              <Card title="By model" className="card--flush">
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Model</th>
                        <th>Sandboxes</th>
                        <th>Mean overall</th>
                        <th>Mean total (weighted)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {modelGroups.map((g) => (
                        <tr key={g.model}>
                          <td className="mono" style={{ fontSize: "0.82rem" }}>
                            {g.model}
                          </td>
                          <td className="num">{g.count}</td>
                          <td className="num">
                            {g.overall.mean !== null ? (
                              <span
                                className={`score-value score-value--${scoreTone(g.overall.mean)}`}
                              >
                                {fmtMeanSd(g.overall)}
                              </span>
                            ) : (
                              <span className="score-na">—</span>
                            )}
                          </td>
                          <td className="num">
                            {g.meanTotal !== null ? (
                              <span className="score-value">
                                {Math.round(g.meanTotal * 10) / 10}
                              </span>
                            ) : (
                              <span className="score-na">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ) : null}

            <AnalyticsSection runId={runId} />

            <Card title="Artifacts">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Sandbox</th>
                      <th>Artifact path</th>
                      <th>Downloads</th>
                      <th>Preview</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sandboxes.map((sb) => {
                      const arts = sb.artifacts ?? [];
                      const kindById = new Map(arts.map((a) => [a.id, a.kind]));
                      const artifactIds =
                        arts.length > 0
                          ? arts.map((a) => a.id).filter(Boolean)
                          : (sb.artifact_ids ?? []);
                      // PR25 prompt cells: the downloadable output.txt IS
                      // the submission — expose an inline read next to the
                      // download chips.
                      const outputArt = arts.find((a) => a.kind === "output");
                      const promptCell =
                        sb.harness_config?.adapter === "prompt";
                      return (
                        <tr key={sb.sandbox_id}>
                          <td className="num" title={sb.sandbox_id}>
                            {shortId(sb.sandbox_id)}
                            {sb.name ? (
                              <div className="faint" style={{ fontSize: "0.7rem" }}>
                                {sb.name}
                              </div>
                            ) : null}
                          </td>
                          <td className="mono" style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>
                            {sb.artifact_path ?? <span className="faint">—</span>}
                          </td>
                          <td>
                            {artifactIds.length > 0 || sb.artifact_path ? (
                              <div className="chip-row">
                                {artifactIds.map((id) => (
                                  <a
                                    key={id}
                                    className="chip"
                                    style={{ textDecoration: "none" }}
                                    href={artifactDownloadUrl(id)}
                                    title={`Download artifact ${id}`}
                                  >
                                    ⬇ {kindById.get(id) ?? shortId(id)}
                                  </a>
                                ))}
                                {outputArt ? (
                                  <OutputView
                                    artifactId={outputArt.id}
                                    filename={outputArt.path?.split("/").pop() || "output.txt"}
                                  />
                                ) : null}
                                {artifactIds.length === 0 ? (
                                  <span className="faint" style={{ fontSize: "0.8rem" }}>
                                    id not exposed by API yet
                                  </span>
                                ) : null}
                                {sb.artifact_path ? (
                                  <button
                                    type="button"
                                    className="chip"
                                    style={{ textDecoration: "none" }}
                                    onClick={() => setBrowseFor(sb.sandbox_id)}
                                    title="Browse the artifact's files (workspace/, or output.txt for prompt cells) and diff them against a sibling"
                                  >
                                    📂 browse
                                  </button>
                                ) : null}
                              </div>
                            ) : (
                              <span className="faint" style={{ fontSize: "0.8rem" }}>
                                no artifact
                              </span>
                            )}
                          </td>
                          <td>
                            {promptCell ? (
                              <span
                                className="faint"
                                style={{ fontSize: "0.8rem" }}
                                title="Prompt cells ran no container — there is no workspace to preview"
                              >
                                no preview — prompt cell
                              </span>
                            ) : sb.artifact_path ? (
                              <PreviewControls
                                runId={runId}
                                sandboxId={sb.sandbox_id}
                                previewable={sb.previewable ?? false}
                                candidates={sb.preview_candidates ?? []}
                                thumbnail={sb.thumbnail ?? null}
                              />
                            ) : (
                              <span className="faint" style={{ fontSize: "0.8rem" }}>
                                no artifact
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>

            <p className="faint" style={{ fontSize: "0.78rem" }}>
              Scores are written by the evaluator against the frozen rubric
              {run?.finished_at ? <> · run finished {formatTs(run.finished_at)}</> : null}.
            </p>
          </>
        )}
      </div>

      {browseFor
        ? (() => {
            const sb = sandboxes.find((x) => x.sandbox_id === browseFor);
            if (!sb) return null;
            const rowLabel = (x: SandboxResult) =>
              `${x.name ?? harnessConfigLabel(x.harness_config)} · ${shortId(x.sandbox_id)}`;
            return (
              <FileBrowser
                sandboxId={browseFor}
                label={rowLabel(sb)}
                peers={sandboxes
                  .filter(
                    (x) => x.sandbox_id !== browseFor && !!x.artifact_path,
                  )
                  .map((x) => ({ id: x.sandbox_id, label: rowLabel(x) }))}
                onClose={() => setBrowseFor(null)}
              />
            );
          })()
        : null}
    </main>
  );
}
