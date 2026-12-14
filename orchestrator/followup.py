"""Multi-turn runs — "Add next prompt" on a finished sandbox.

A follow-up turn continues a terminal cell with a new prompt on the SAME
workspace. Decision (was "resume-in-place vs respawn-from-snapshot TBD"):
**respawn from the snapshot**. ``finalize_sandbox`` removes a cell's
container once its artifact is captured, so there is nothing left to resume
— and a snapshot respawn is the only shape that also works when sandboxes
schedule onto other hosts (Kubernetes backend). Each turn is therefore a NEW
``Sandbox`` row:

- workspace seeded from the parent turn's artifact (``copy_seed`` — the
  same path task-input seeds use), harness config copied verbatim so the
  turn runs the identical harness/model/skill packs;
- ``harness_config.follow_up`` = ``{turn, parent_sandbox_id, root_sandbox_id,
  prompt, history}`` links the chain; the row is named ``<cell> · turn N``;
- its own event stream phase (``follow_up_*`` checkpoints), artifact
  snapshot, and Score rows — earlier turns' artifacts and scores are never
  touched (events stay append-only), so results show the turns side by side.

The harness process itself starts fresh (CLI harnesses keep no session we
could reattach to), so the turn's prompt restates the original task and the
earlier follow-ups ahead of the new instruction.

Run status: ``done|failed → running → evaluating → done|failed``. The turn
holds an execution slot like any run; the API refuses it (409) while other
runs fill the slots rather than queueing a follow-up behind them.
"""

from __future__ import annotations

import logging
import re
import uuid
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from db.models import Rubric, Run, Sandbox
from sandbox import seeds
from sandbox.runtime import SandboxRuntime

from . import lifecycle, monitor, pacing, prompt_cell, provision, state_machine
from .events import emit

log = logging.getLogger(__name__)

#: Longest follow-up chain per cell (turn 1 = the original run).
MAX_TURNS = 10

_TURN_SUFFIX_RE = re.compile(r" · turn \d+$")


class FollowUpError(Exception):
    """A follow-up that can't start — ``status_code`` is the API mapping."""

    def __init__(self, message: str, status_code: int = 409) -> None:
        super().__init__(message)
        self.status_code = status_code


def turn_of(harness_config: dict[str, Any] | None) -> int:
    """1 for an original cell, N for its (N-1)th follow-up."""
    fu = (harness_config or {}).get("follow_up")
    try:
        return int(fu["turn"]) if fu else 1
    except (KeyError, TypeError, ValueError):
        return 1


def compose_prompt(original: str, history: list[str], prompt: str) -> str:
    """The task text a follow-up turn's harness receives."""
    lines = [
        (
            "You are continuing earlier work. The workspace already contains "
            "the result of the previous turn(s) — build on those files; do "
            "not start over."
        ),
        "",
        "## Original task",
        original.strip(),
    ]
    for i, prev in enumerate(history, start=2):
        lines += ["", f"## Follow-up (turn {i}, already done)", prev.strip()]
    lines += ["", "## New instruction (do this now)", prompt.strip()]
    return "\n".join(lines)


def prepare(session: Session, parent: Sandbox, prompt: str) -> Sandbox:
    """Request-time half: validate, insert the turn's Sandbox row, move the
    run to ``running`` and stamp ``follow_up_requested`` — one transaction
    (caller commits). Raises :class:`FollowUpError` when it can't start."""
    # Row-lock the run so two simultaneous requests can't both see it
    # terminal and start two turns at once.
    run = session.execute(
        select(Run)
        .where(Run.id == parent.run_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).scalar_one()
    if run.status not in ("done", "failed"):
        raise FollowUpError(
            f"run is {run.status!r} — a next prompt can only be added once "
            "the run has finished"
        )
    if parent.status not in state_machine.SANDBOX_TERMINAL:
        raise FollowUpError(f"sandbox is still {parent.status!r}")
    hc = dict(parent.harness_config or {})
    if prompt_cell.is_prompt_config(hc):
        raise FollowUpError(
            "prompt cells have no workspace to continue — add the next "
            "prompt to a sandboxed cell"
        )
    workspace = Path(parent.artifact_path) / "workspace" if parent.artifact_path else None
    if workspace is None or not workspace.is_dir():
        raise FollowUpError(
            "this sandbox has no workspace snapshot to continue from"
        )
    turn = turn_of(hc) + 1
    if turn > MAX_TURNS:
        raise FollowUpError(f"turn limit reached ({MAX_TURNS} turns per cell)")
    has_rubric = session.scalar(
        select(func.count(Rubric.id)).where(
            Rubric.run_id == run.id, Rubric.status == "approved"
        )
    )
    if not has_rubric:
        raise FollowUpError("run has no approved rubric to score the turn with")
    active = int(
        session.scalar(
            select(func.count(Run.id)).where(
                Run.id != run.id, Run.status.in_(pacing.ACTIVE_RUN_STATES)
            )
        )
        or 0
    )
    if active >= pacing.max_concurrent_runs():
        raise FollowUpError(
            "another run is executing — add the next prompt once it finishes"
        )

    prev = hc.get("follow_up") or {}
    history = [*list(prev.get("history") or [])]
    if prev.get("prompt"):
        history.append(str(prev["prompt"]))
    root_id = str(prev.get("root_sandbox_id") or parent.id)
    # Per-turn provenance is rewritten at spawn (seed/seed_sha) — drop the
    # parent's so the row never claims the original task-input hash.
    hc.pop("seed", None)
    hc.pop("seed_sha", None)
    hc["follow_up"] = {
        "turn": turn,
        "parent_sandbox_id": str(parent.id),
        "root_sandbox_id": root_id,
        "prompt": prompt,
        "history": history,
    }
    sid = uuid.uuid4()
    base = _TURN_SUFFIX_RE.sub("", parent.name or f"sandbox-{str(parent.id)[:8]}")
    suffix = f" · turn {turn}"
    child = Sandbox(
        id=sid,
        run_id=run.id,
        harness_config=hc,
        status="provisioning",
        name=base[: 255 - len(suffix)] + suffix,
    )
    session.add(child)
    state_machine.transition(session, run, "running")
    run.finished_at = None
    emit(
        session,
        run_id=run.id,
        sandbox_id=sid,
        event_type="checkpoint",
        payload={
            "stage": "follow_up_requested",
            "turn": turn,
            "parent_sandbox_id": str(parent.id),
            "root_sandbox_id": root_id,
            "prompt": prompt,
        },
    )
    return child


def _finish(
    session_factory: sessionmaker[Session],
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    *,
    message: str | None = None,
) -> None:
    """Close the turn: the run is ``done`` iff it holds ≥1 Score row (the
    lifecycle rule — earlier turns' scores count, so a failed follow-up
    restores a previously-done run to ``done``)."""
    total = lifecycle._score_count(session_factory, run_id)
    turn_scores = lifecycle._sandbox_score_count(session_factory, sandbox_id)
    payload: dict[str, Any] = {
        "stage": "follow_up_finished",
        "sandbox_id": str(sandbox_id),
        "scores_total": total,
        "scores_for_turn": turn_scores,
        "to_status": "done" if total > 0 else "failed",
    }
    if message is not None:
        payload["error"] = message
        lifecycle._emit_run_event(
            session_factory,
            run_id,
            event_type="error",
            payload={"stage": "follow_up", "message": message},
        )
    lifecycle._set_run_status(
        session_factory,
        run_id,
        payload["to_status"],
        finished=True,
        event_payload=payload,
    )


async def run_follow_up(
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    *,
    session_factory: sessionmaker[Session],
    runtime: SandboxRuntime,
    settings: Any,
    evaluator_fn: Any | None = None,
) -> None:
    """Background half: launch → monitor → evaluate the one turn. Never
    raises — a crash still returns the run to a terminal status."""
    try:
        await _run_follow_up(
            run_id,
            sandbox_id,
            session_factory=session_factory,
            runtime=runtime,
            settings=settings,
            evaluator_fn=evaluator_fn,
        )
    except Exception as exc:
        log.exception("follow_up: run %s sandbox %s crashed", run_id, sandbox_id)
        try:
            with session_factory() as session:
                sb = session.get(Sandbox, sandbox_id)
                live = sb is not None and sb.status not in state_machine.SANDBOX_TERMINAL
            if live:
                await monitor.finalize_sandbox(
                    session_factory=session_factory,
                    runtime=runtime,
                    run_id=run_id,
                    sandbox_id=sandbox_id,
                    reason="error",
                )
            _finish(
                session_factory,
                run_id,
                sandbox_id,
                message=f"{type(exc).__name__}: {exc}",
            )
        except Exception:
            log.exception("follow_up: could not finalize run %s", run_id)


async def _run_follow_up(
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    *,
    session_factory: sessionmaker[Session],
    runtime: SandboxRuntime,
    settings: Any,
    evaluator_fn: Any | None,
) -> None:
    with session_factory() as session:
        run = session.get(Run, run_id)
        sb = session.get(Sandbox, sandbox_id)
        if run is None or sb is None:
            log.warning("follow_up: run %s / sandbox %s vanished", run_id, sandbox_id)
            return
        hc = dict(sb.harness_config or {})
        fu = dict(hc.get("follow_up") or {})
        parent = session.get(Sandbox, uuid.UUID(str(fu["parent_sandbox_id"])))
        parent_ws = (
            Path(parent.artifact_path) / "workspace"
            if parent is not None and parent.artifact_path
            else None
        )
        session.expunge(run)

    if parent_ws is None or not parent_ws.is_dir():
        provision._mark_spawn_failed(
            session_factory,
            run_id=run_id,
            sandbox_id=sandbox_id,
            message="previous turn's workspace snapshot is gone",
        )
        _finish(session_factory, run_id, sandbox_id)
        return

    # A fresh allowance for the turn: the run-wide token ceiling the cred
    # and monitor enforce is "spent so far + the run's token budget", so a
    # run that finished near its cap can still take a follow-up.
    budgets = provision.budgets_for(run)
    spent = lifecycle._run_tokens_used(session_factory, run_id)
    # auto_extend's +50% is of the turn's own allowance, not of the ceiling
    # inflated by earlier turns' spend.
    budgets["token_grant_base"] = int(budgets["token_budget"])
    budgets["token_budget"] = int(budgets["token_budget"]) + int(spent)

    seed = seeds.PreparedSeed(
        path=parent_ws,
        sha256="",
        source={
            "type": "follow_up",
            "parent_sandbox_id": str(fu["parent_sandbox_id"]),
            "turn": int(fu["turn"]),
        },
    )
    launched = await provision.launch(
        session_factory=session_factory,
        runtime=runtime,
        run=run,
        budgets=budgets,
        sandbox_id=sandbox_id,
        harness_config=hc,
        settings=settings,
        seed=seed,
        task_prompt=compose_prompt(
            run.task_prompt, list(fu.get("history") or []), str(fu["prompt"])
        ),
    )
    if launched is None:
        _finish(session_factory, run_id, sandbox_id)
        return

    lifecycle._emit_run_event(
        session_factory,
        run_id,
        event_type="checkpoint",
        payload={
            "stage": "follow_up_running",
            "sandbox_id": str(sandbox_id),
            "turn": int(fu["turn"]),
            "token_budget": budgets["token_budget"],
        },
    )
    await monitor.watch_sandbox(
        session_factory=session_factory,
        runtime=runtime,
        settings=settings,
        run_id=run_id,
        sandbox_id=sandbox_id,
        budgets=budgets,
    )

    lifecycle._set_run_status(
        session_factory,
        run_id,
        "evaluating",
        event_payload={
            "stage": "follow_up_evaluating",
            "sandbox_id": str(sandbox_id),
        },
    )
    await lifecycle._evaluate_all(
        session_factory=session_factory,
        runtime=runtime,
        settings=settings,
        run=run,
        evaluator_fn=evaluator_fn,
        sandbox_ids=[sandbox_id],
    )
    _finish(session_factory, run_id, sandbox_id)
