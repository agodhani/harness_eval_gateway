/**
 * Per-cell judge provenance shown under each results column: which judge
 * path scored it (`eval_scored` payload `mode`) and whether measured
 * evidence capped the scores (`objective_cap`, evaluator/objective_cap.py).
 *
 * Pure + import-light: runs under `node --test` (type-stripped).
 */
export type JudgeBadge = {
  label: string;
  tone: "teal" | "amber" | "gray";
  title: string;
  /** Shown under the badge — what the reader should make of it. */
  note?: string;
};

export function modeBadge(mode: string): JudgeBadge {
  switch (mode) {
    case "agentic":
      return {
        label: "agentic",
        tone: "teal",
        title:
          "Scored by the agentic judge — a miniloop sandbox read the workspace and wrote scores.json",
      };
    case "direct_fallback":
      return {
        label: "fallback",
        tone: "amber",
        title:
          "Scored by the direct fallback — a single control-plane LLM call (the eval sandbox failed or was disabled)",
        note: "The judge sandbox produced no usable scores, so one direct model call scored this cell from collected excerpts of the submission, without exploring the workspace. Less reliable.",
      };
    default:
      return { label: mode, tone: "gray", title: `Judge mode: ${mode}` };
  }
}

/** `objective_cap` payload → badge, or null when no ceiling applied. */
export function capBadge(cap: unknown): JudgeBadge | null {
  if (!cap || typeof cap !== "object") return null;
  const c = cap as Record<string, unknown>;
  const reason = typeof c.reason === "string" ? c.reason : "";
  const ceiling = typeof c.ceiling === "number" ? c.ceiling : null;
  if (!reason || ceiling === null) return null;
  const pct = `${Math.round(ceiling * 100)}%`;
  const lowered = Array.isArray(c.capped) && c.capped.length > 0;
  if (c.verified === false) {
    return {
      label: "unverified",
      tone: "amber",
      title: `No tests ran against this submission, so scores are limited to ${pct} of each scale`,
      note: lowered
        ? `No tests ran, so the judge's scores were capped at ${pct} of each scale.`
        : `No tests ran; scores above ${pct} of each scale would have been capped.`,
    };
  }
  if (!lowered) return null;
  return {
    label: `capped at ${pct}`,
    tone: "amber",
    title: `Scores limited to ${pct} of each scale: ${reason}`,
    note: `Scores capped at ${pct} of each scale: ${reason}.`,
  };
}

/** The `eval_scored` events that describe the scores on screen. With a rubric
 * version pinned, only that version's passes count — an unscored version
 * must not inherit another version's provenance. Events that predate the
 * `rubric_version` stamp can't be attributed, so they apply only while no
 * event carries a version at all. */
export function scoredEventsFor<E extends { payload?: Record<string, unknown> | null }>(
  events: readonly E[],
  version: number | null,
): readonly E[] {
  if (version == null) return events;
  const versionOf = (e: E) => (e.payload ?? {}).rubric_version;
  if (!events.some((e) => typeof versionOf(e) === "number")) return events;
  return events.filter((e) => versionOf(e) === version);
}

/** One badge for a cell from each judge's `objective_cap`: a judge whose
 * score was lowered explains the merged result even when another judge
 * stayed under the ceiling. */
export function capBadgeFor(caps: readonly unknown[]): JudgeBadge | null {
  const lowered = (c: unknown) =>
    !!c &&
    typeof c === "object" &&
    Array.isArray((c as { capped?: unknown }).capped) &&
    ((c as { capped: unknown[] }).capped.length > 0);
  const hit = caps.find(lowered);
  if (hit) return capBadge(hit);
  // Each judge generates its own tests, so "no tests ran" describes the
  // cell only when it holds for every judge that reported.
  const reported = caps.filter((c) => !!c);
  const badges = reported.map(capBadge);
  return badges.length && badges.every((b) => b !== null) ? badges[0] : null;
}
