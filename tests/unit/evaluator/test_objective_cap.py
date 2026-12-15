"""Judge scores are bounded by the measured exec / generated-test signals."""

from __future__ import annotations

from evaluator.objective_cap import apply_ceiling, objective_ceiling
from evaluator.scores import ParsedScores, ScoreEntry
from scoring.models import AnalysisReport, SignalReport


def _tests(name: str, passed: int, failed: int, errors: int = 0) -> SignalReport:
    return SignalReport(
        name=name,
        metrics={
            "build_ok": True,
            "tests_detected": True,
            "tests_passed": passed,
            "tests_failed": failed,
            "tests_errors": errors,
        },
    )


def _report(*signals: SignalReport) -> AnalysisReport:
    return AnalysisReport(signals=list(signals))


EXEC_NO_TESTS = SignalReport(
    name="exec", metrics={"build_ok": True, "tests_detected": False}
)
PERFECT = ParsedScores(
    entries=[ScoreEntry("functional_requirements", 10.0, "All tests pass.")],
    overall=10.0,
    summary="Flawless.",
)
SCALES = {"functional_requirements": (0.0, 10.0, 1.0)}


def test_nothing_measurable_means_no_ceiling() -> None:
    assert objective_ceiling(None) is None
    assert objective_ceiling(_report()) is None
    skipped = SignalReport(name="exec", status="skipped")
    assert objective_ceiling(_report(skipped)) is None


def test_untested_python_submission_is_capped_as_unverified() -> None:
    """The audited case: a crashing module with no tests scored 10/10."""
    skipped_gen = SignalReport(name="generated_tests", status="skipped")
    ceiling = objective_ceiling(_report(EXEC_NO_TESTS, skipped_gen))
    assert ceiling is not None and not ceiling.verified

    capped, payload = apply_ceiling(PERFECT, ceiling, SCALES)

    assert [e.score for e in capped.entries] == [5.0]
    assert capped.overall == 5.0
    assert capped.entries[0].rationale.startswith("[Capped from 10 to 5: unverified")
    assert "All tests pass." in capped.entries[0].rationale
    assert payload == {
        "ceiling": 0.5,
        "reason": "unverified: no tests ran against this submission",
        "verified": False,
        "capped": ["functional_requirements", "overall"],
    }


def test_build_failure_caps_hardest() -> None:
    broken = SignalReport(name="exec", metrics={"build_ok": False})
    capped, _ = apply_ceiling(PERFECT, objective_ceiling(_report(broken)), SCALES)
    assert capped.overall == 2.0


def test_ceiling_follows_the_worst_pass_rate() -> None:
    report = _report(_tests("exec", 4, 0), _tests("generated_tests", 2, 6))
    ceiling = objective_ceiling(report)
    assert ceiling is not None and ceiling.verified
    assert round(ceiling.fraction, 3) == 0.475
    assert "25% of the generated tests passed" in ceiling.reason


def test_all_tests_passing_leaves_scores_alone() -> None:
    report = _report(_tests("exec", 4, 0), _tests("generated_tests", 8, 0))
    assert objective_ceiling(report) is None
    assert apply_ceiling(PERFECT, None, SCALES) == (PERFECT, None)


def test_generated_suite_errors_are_not_held_against_the_submission() -> None:
    report = _report(EXEC_NO_TESTS, _tests("generated_tests", 0, 0, errors=5))
    ceiling = objective_ceiling(report)
    assert ceiling is not None and not ceiling.verified


def test_own_test_errors_count_as_failures() -> None:
    ceiling = objective_ceiling(_report(_tests("exec", 0, 0, errors=3)))
    assert ceiling is not None and round(ceiling.fraction, 2) == 0.3


def test_cap_never_raises_and_respects_dimension_scale() -> None:
    parsed = ParsedScores(
        entries=[ScoreEntry("a", 1.0, "low"), ScoreEntry("b", 5.0, "top of 1-5")],
        overall=3.0,
    )
    ceiling = objective_ceiling(_report(EXEC_NO_TESTS))
    capped, payload = apply_ceiling(parsed, ceiling, {"b": (1.0, 5.0, 1.0)})
    assert [e.score for e in capped.entries] == [1.0, 3.0]
    assert capped.overall == 3.0
    assert payload is not None and payload["capped"] == ["b"]


def test_hung_own_suite_counts_as_failing_not_untested() -> None:
    hung = SignalReport(
        name="exec",
        metrics={
            "build_ok": True,
            "tests_detected": True,
            "tests_passed": 0,
            "tests_failed": 0,
            "tests_errors": 0,
            "tests_timed_out": True,
        },
    )
    ceiling = objective_ceiling(_report(hung))
    assert ceiling is not None and ceiling.verified
    assert round(ceiling.fraction, 2) == 0.3


def test_synthesized_overall_is_recomputed_from_capped_dimensions() -> None:
    parsed = ParsedScores(
        entries=[ScoreEntry("a", 10.0, ""), ScoreEntry("b", 2.0, "")],
        overall=6.0,
        overall_synthesized=True,
    )
    scales = {"a": (0.0, 10.0, 1.0), "b": (0.0, 10.0, 1.0)}
    capped, payload = apply_ceiling(
        parsed, objective_ceiling(_report(EXEC_NO_TESTS)), scales
    )
    assert [e.score for e in capped.entries] == [5.0, 2.0]
    assert capped.overall == 3.5  # mean of the stored rows, not min(6, 5)
    assert payload is not None and payload["capped"] == ["a", "overall"]
