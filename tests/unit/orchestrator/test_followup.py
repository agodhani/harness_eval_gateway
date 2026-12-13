"""Multi-turn runs — follow-up turns on a finished sandbox ("Add next prompt").

Hermetic (sqlite + FakeRuntime + fake evaluator), same fixtures as
test_rescore.py.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest
from sqlalchemy import select

from db.models import Event, Run, Sandbox, Score
from orchestrator import followup, pacing, runner

from .conftest import make_run, make_sandbox, run_config
from .test_rescore import _artifact_sandbox, _rubric, _score_writing_evaluator


def _stages(session_factory, run_id) -> list[str]:
    with session_factory() as s:
        rows = s.execute(
            select(Event).where(Event.run_id == run_id).order_by(Event.ts, Event.id)
        ).scalars()
        return [str((e.payload or {}).get("stage")) for e in rows]


def _prepare(session_factory, parent_id: uuid.UUID, prompt: str) -> uuid.UUID:
    with session_factory() as s:
        child = followup.prepare(s, s.get(Sandbox, parent_id), prompt)
        s.commit()
        return child.id


@pytest.fixture()
def done_run(session_factory, artifact_root: Path):
    run = make_run(
        session_factory,
        status="done",
        task_prompt="build a todo app",
        config=run_config(
            budgets={"max_iters": 10, "token_budget": 1000, "wall_clock_seconds": 60}
        ),
    )
    _rubric(session_factory, run.id, version=1)
    parent = _artifact_sandbox(session_factory, artifact_root, run.id)
    with session_factory() as s:
        row = s.get(Sandbox, parent.id)
        row.name = "plain"
        row.harness_config = {
            "adapter": "miniloop",
            "skill_packs": ["pack-a"],
            "seed_sha": "abc",
            "seed": {"type": "repo"},
        }
        s.add(Score(sandbox_id=parent.id, dimension="overall", score=5.0))
        s.commit()
    return run, parent


async def test_follow_up_runs_new_turn_on_parent_workspace(
    session_factory, settings, fake_runtime, artifact_root, done_run
) -> None:
    run, parent = done_run
    child_id = _prepare(session_factory, parent.id, "add a dark mode")

    with session_factory() as s:
        child = s.get(Sandbox, child_id)
        assert s.get(Run, run.id).status == "running"
        assert child.status == "provisioning"
        assert child.name == "plain · turn 2"
        fu = child.harness_config["follow_up"]
        assert fu == {
            "turn": 2,
            "parent_sandbox_id": str(parent.id),
            "root_sandbox_id": str(parent.id),
            "prompt": "add a dark mode",
            "history": [],
        }
        # Same harness config; the parent's task-input provenance is not
        # carried over (the turn records its own seed at spawn).
        assert child.harness_config["skill_packs"] == ["pack-a"]
        assert "seed_sha" not in child.harness_config

    calls: list = []
    await followup.run_follow_up(
        run.id,
        child_id,
        session_factory=session_factory,
        runtime=fake_runtime,
        settings=settings,
        evaluator_fn=_score_writing_evaluator(calls),
    )

    (spec,) = fake_runtime.spawned
    assert spec.sandbox_id == str(child_id)
    assert Path(spec.seed_host_path) == Path(parent.artifact_path) / "workspace"
    # The previous turn's files are in the new workspace before launch.
    assert (Path(spec.workspace_host_path) / "hello.txt").read_text() == "hi\n"
    prompt_env = [v for v in spec.env.values() if "add a dark mode" in v]
    assert prompt_env and "build a todo app" in prompt_env[0]

    with session_factory() as s:
        child = s.get(Sandbox, child_id)
        assert s.get(Run, run.id).status == "done"
        assert s.get(Run, run.id).finished_at is not None
        assert child.status == "done"
        assert child.artifact_path == str(artifact_root / str(run.id) / str(child_id))
        assert child.harness_config["seed"]["type"] == "follow_up"
        # Parent untouched; only the new turn was judged.
        assert s.get(Sandbox, parent.id).status == "done"
        assert [c["sandbox_id"] for c in calls] == [child_id]
        # The judge diffs the turn against what it started from — the
        # previous turn's snapshot, not the run's task-input seed (which a
        # run without task inputs doesn't even have).
        assert calls[0]["runtime"] is fake_runtime
        assert calls[0]["seed_dir"] == Path(parent.artifact_path) / "workspace"
        assert s.scalar(
            select(Score.score).where(Score.sandbox_id == parent.id)
        ) == 5.0
    stages = _stages(session_factory, run.id)
    for stage in (
        "follow_up_requested",
        "follow_up_running",
        "sandbox_finalized",
        "follow_up_evaluating",
        "follow_up_finished",
    ):
        assert stage in stages, stages
    assert stages.index("follow_up_requested") < stages.index("follow_up_finished")


async def test_follow_up_gets_a_fresh_token_allowance(
    session_factory, settings, fake_runtime, done_run, monkeypatch
) -> None:
    run, parent = done_run
    child_id = _prepare(session_factory, parent.id, "more")
    monkeypatch.setattr(followup.lifecycle, "_run_tokens_used", lambda sf, rid: 990)
    seen: dict = {}

    async def fake_watch(**kwargs):
        seen.update(kwargs["budgets"])
        return "agent_done"

    monkeypatch.setattr(followup.monitor, "watch_sandbox", fake_watch)
    await followup.run_follow_up(
        run.id,
        child_id,
        session_factory=session_factory,
        runtime=fake_runtime,
        settings=settings,
        evaluator_fn=_score_writing_evaluator([]),
    )
    assert seen["token_budget"] == 1990
    assert seen["token_grant_base"] == 1000


async def test_chained_turns_carry_history(
    session_factory, settings, fake_runtime, done_run
) -> None:
    run, parent = done_run
    t2 = _prepare(session_factory, parent.id, "second")
    await followup.run_follow_up(
        run.id, t2, session_factory=session_factory, runtime=fake_runtime,
        settings=settings, evaluator_fn=_score_writing_evaluator([]),
    )
    t3 = _prepare(session_factory, t2, "third")
    with session_factory() as s:
        child = s.get(Sandbox, t3)
        assert child.name == "plain · turn 3"
        assert child.harness_config["follow_up"]["history"] == ["second"]
        assert child.harness_config["follow_up"]["root_sandbox_id"] == str(parent.id)
        assert child.harness_config["follow_up"]["parent_sandbox_id"] == str(t2)
    text = followup.compose_prompt("orig", ["second"], "third")
    assert text.index("orig") < text.index("second") < text.index("third")


async def test_spawn_failure_restores_done(
    session_factory, settings, fake_runtime, done_run
) -> None:
    run, parent = done_run
    child_id = _prepare(session_factory, parent.id, "x")
    fake_runtime.spawn_fail_ids = {str(child_id)}
    await followup.run_follow_up(
        run.id, child_id, session_factory=session_factory, runtime=fake_runtime,
        settings=settings, evaluator_fn=_score_writing_evaluator([]),
    )
    with session_factory() as s:
        assert s.get(Sandbox, child_id).status == "failed"
        # The earlier turn's scores still stand, so the run is done again.
        assert s.get(Run, run.id).status == "done"


@pytest.mark.parametrize(
    "mutate, needle",
    [
        (lambda s, run, sb: setattr(run, "status", "running"), "finished"),
        (lambda s, run, sb: setattr(run, "status", "cancelled"), "finished"),
        (lambda s, run, sb: setattr(sb, "artifact_path", None), "no workspace"),
        (
            lambda s, run, sb: setattr(sb, "harness_config", {"adapter": "prompt"}),
            "prompt cells",
        ),
        (
            lambda s, run, sb: setattr(
                sb, "harness_config", {"follow_up": {"turn": followup.MAX_TURNS}}
            ),
            "turn limit",
        ),
    ],
)
def test_prepare_rejections(session_factory, done_run, mutate, needle) -> None:
    run, parent = done_run
    with session_factory() as s:
        mutate(s, s.get(Run, run.id), s.get(Sandbox, parent.id))
        s.commit()
    with session_factory() as s, pytest.raises(followup.FollowUpError, match=needle):
        followup.prepare(s, s.get(Sandbox, parent.id), "x")


def test_prepare_refuses_while_slots_are_full(
    session_factory, done_run, monkeypatch
) -> None:
    _run, parent = done_run
    make_run(session_factory, status="running")
    with session_factory() as s, pytest.raises(followup.FollowUpError, match="another run"):
        followup.prepare(s, s.get(Sandbox, parent.id), "x")
    monkeypatch.setattr(pacing, "max_concurrent_runs", lambda: 2)
    assert _prepare(session_factory, parent.id, "x")


def test_startup_sweep_rescues_run_cut_off_mid_follow_up(
    session_factory, done_run
) -> None:
    run, parent = done_run
    child_id = _prepare(session_factory, parent.id, "x")
    runner._fail_run_and_sandboxes(session_factory, run.id)
    with session_factory() as s:
        assert s.get(Run, run.id).status == "done"
        assert s.get(Sandbox, child_id).status == "failed"


def test_first_pass_running_run_still_fails_on_sweep(session_factory) -> None:
    run = make_run(session_factory, status="running")
    sb = make_sandbox(session_factory, run.id)
    with session_factory() as s:
        s.add(Score(sandbox_id=sb.id, dimension="overall", score=1.0))
        s.commit()
    runner._fail_run_and_sandboxes(session_factory, run.id)
    with session_factory() as s:
        assert s.get(Run, run.id).status == "failed"
