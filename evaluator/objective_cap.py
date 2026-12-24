"""Cap judge scores at what the measured evidence supports.

A small judge can award full marks to a submission that does not run. The
exec and generated-test signals are measurements, so they bound the judge:
no judge score may exceed the ceiling they imply. Capping only ever lowers.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any

from evaluator.scores import ParsedScores, ScoreEntry, synthesized_overall
from evaluator.testgen import SIGNAL_NAME as GENERATED_TESTS_SIGNAL
from scoring.checkers import fold_dimension_name
from scoring.models import AnalysisReport, SignalReport

#: Ceilings as a fraction of each dimension's scale.
BUILD_FAILED_CEILING = 0.2
#: Python submission that no test ever exercised: nothing confirms it works.
UNVERIFIED_CEILING = 0.5
#: Tests ran: ceiling climbs linearly from here (none pass) to 1.0 (all pass).
#: Above zero because a generated suite can itself be wrong.
TESTS_FLOOR_CEILING = 0.3


@dataclass(frozen=True)
class Ceiling:
    fraction: float
    reason: str
    #: False when no test ran against the submission.
    verified: bool


def _pass_rate(sig: SignalReport | None, *, count_errors: bool) -> float | None:
    """Pass rate of a signal that actually ran tests, else None.

    ``count_errors`` is off for the generated suite: a test that errors
    before asserting is as likely the generator's bug as the submission's.
    """
    if sig is None or sig.status != "ok" or not sig.metrics.get("tests_detected"):
        return None
    m = sig.metrics
    counts = [m.get(k) for k in ("tests_passed", "tests_failed", "tests_errors")]
    if not all(isinstance(c, int) and not isinstance(c, bool) and c >= 0 for c in counts):
        return None
    total = sum(counts) if count_errors else counts[0] + counts[1]
    if not total and count_errors and m.get("tests_timed_out"):
        return 0.0  # the submission's own suite hung: it did not pass
    return counts[0] / total if total else None


def objective_ceiling(report: AnalysisReport | None) -> Ceiling | None:
    """The ceiling the objective signals imply, or None when they imply none.

    None covers both "nothing was measurable" (no exec result: non-Python
    workspace, prompt cell, exec scoring off) and "every test passed".
    """
    exec_sig = report.signal("exec") if report else None
    if exec_sig is None or exec_sig.status != "ok":
        return None
    if exec_sig.metrics.get("build_ok") is False:
        return Ceiling(BUILD_FAILED_CEILING, "the submission does not compile", True)
    rates = {
        label: rate
        for label, rate in (
            ("the submission's own tests", _pass_rate(exec_sig, count_errors=True)),
            (
                "the generated tests",
                _pass_rate(report.signal(GENERATED_TESTS_SIGNAL), count_errors=False),
            ),
        )
        if rate is not None
    }
    if not rates:
        return Ceiling(
            UNVERIFIED_CEILING,
            "unverified: no tests ran against this submission",
            False,
        )
    label, rate = min(rates.items(), key=lambda kv: kv[1])
    if rate >= 1.0:
        return None
    fraction = TESTS_FLOOR_CEILING + (1.0 - TESTS_FLOOR_CEILING) * rate
    return Ceiling(fraction, f"{rate:.0%} of {label} passed", True)


def _cap(score: float, lo: float, hi: float, fraction: float) -> float:
    return min(score, round(lo + (hi - lo) * fraction, 2))


def apply_ceiling(
    parsed: ParsedScores,
    ceiling: Ceiling | None,
    scales: dict[str, tuple[float, float, float]],
) -> tuple[ParsedScores, dict[str, Any] | None]:
    """Lower every score above ``ceiling``; returns the event payload too."""
    if ceiling is None:
        return parsed, None
    lowered: list[str] = []

    def note(old: float, new: float) -> str:
        return f"[Capped from {old:g} to {new:g}: {ceiling.reason}.]"

    entries: list[ScoreEntry] = []
    for entry in parsed.entries:
        lo, hi, _ = scales.get(fold_dimension_name(entry.dimension), (0.0, 10.0, 1.0))
        if not hi > lo:
            lo, hi = 0.0, 10.0
        new = _cap(entry.score, lo, hi, ceiling.fraction)
        if new < entry.score:
            lowered.append(entry.dimension)
            entry = replace(
                entry,
                score=new,
                rationale=f"{note(entry.score, new)} {entry.rationale}".strip(),
            )
        entries.append(entry)
    overall, summary = parsed.overall, parsed.summary
    if overall is not None:
        # A synthesized overall is a function of the dimensions: recompute
        # it from the capped ones instead of capping the stale aggregate.
        new = (
            min(overall, synthesized_overall(entries, scales))
            if parsed.overall_synthesized and lowered
            else _cap(overall, 0.0, 10.0, ceiling.fraction)
        )
        if new < overall:
            lowered.append("overall")
            summary = f"{note(overall, new)} {summary}".strip()
            overall = new
    payload = {
        "ceiling": round(ceiling.fraction, 3),
        "reason": ceiling.reason,
        "verified": ceiling.verified,
        "capped": lowered,
    }
    if not lowered:
        return parsed, payload
    return (
        ParsedScores(
            entries=entries,
            overall=overall,
            overall_synthesized=parsed.overall_synthesized,
            summary=summary,
            warnings=[*parsed.warnings, f"scores capped: {ceiling.reason}"],
        ),
        payload,
    )
