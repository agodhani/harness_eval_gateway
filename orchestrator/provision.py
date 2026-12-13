"""Sandbox provisioning (F2) — skillpack staging, env building, spawn.

:func:`spawn_one` is the per-harness-config unit of work awaited by
``lifecycle.run_lifecycle``. DB access runs directly on the event-loop
thread (tiny queries — see db/session.py); only the blocking file copies
and the ``docker run`` spawn go through ``asyncio.to_thread``.

Sandbox-side network constants: sandboxes live on the ``heg-sandbox``
``--internal`` network where the gateway is reachable ONLY as
``http://gateway:8080`` — that URL (not ``settings.GATEWAY_URL``, which is the
api-side address) goes into sandbox env.
"""

from __future__ import annotations

import asyncio
import logging
import os
import shutil
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from db.models import Run, Sandbox
from gateway.creds import mint_cred
from sandbox import seeds
from sandbox.runtime import SandboxRuntime
from sandbox.spec import SandboxSpec
from skillpack_import.store import imported_root

from . import pacing, state_machine
from .adapters import adapter_image, get_adapter
from .events import emit
from .matrix import sandbox_model, trial_index

log = logging.getLogger(__name__)

# URLs as seen from INSIDE a sandbox container (internal docker network).
GATEWAY_INTERNAL_URL = "http://gateway:8080"
GATEWAY_INGEST_URL = f"{GATEWAY_INTERNAL_URL}/internal/events"

DEFAULT_MAX_ITERS = 50
# Per-run token budget default when the spec leaves it unset — bumped to
# 500k so a real agent task fits (a 200k ceiling starved miniloop runs on
# non-trivial tasks). Gateway-side DEFAULT_RUN_TOKEN_BUDGET matches.
DEFAULT_TOKEN_BUDGET = 500_000
DEFAULT_WALL_CLOCK_SECONDS = 3600
# Cred outlives the wall-clock cap so a sandbox finishing near the deadline
# can still emit its final events.
CRED_TTL_GRACE_SECONDS = 3600


# ---------------------------------------------------------------------------
# skill packs
# ---------------------------------------------------------------------------


def known_skillpacks(*roots: str | Path) -> list[str]:
    """Directory names under the given pack roots — the valid ``skill_packs``
    values at submit time. Multiple roots (vendored ``skillpacks/`` plus the
    imported ``data/skillpacks/``) merge into one namespace; non-directories
    (README.md etc.) are excluded."""
    names: set[str] = set()
    for r in roots:
        root = Path(r)
        if not root.is_dir():
            continue
        names.update(p.name for p in root.iterdir() if p.is_dir())
    return sorted(names)


def stage_skillpacks(
    pack_names: list[str],
    dest_dir: str | Path,
    *,
    source_root: str | Path,
    extra_roots: tuple[str | Path, ...] = (),
) -> Path:
    """Copy the selected pack dirs into ``dest_dir`` (real copies — symlinks
    don't survive bind mounts). Always returns ``dest_dir`` (created even for
    an empty selection so the sandbox sees an empty packs root, NOT the full
    default mount).

    Each pack name is resolved against ``source_root`` first, then
    ``extra_roots`` in order — imported packs live in the data tree
    (``data/skillpacks/``), vendored ones in the repo tree. Pack names are
    unique across roots (imports reject vendored-name collisions), so the
    search order only matters as a defensive default.
    """
    dest = Path(dest_dir)
    dest.mkdir(parents=True, exist_ok=True)
    roots = [Path(source_root), *(Path(r) for r in extra_roots)]
    for name in pack_names:
        src: Path | None = None
        for root in roots:
            cand = root / name
            if not cand.is_dir():
                continue
            # Guard against anything weird slipping past submit validation.
            if cand.resolve().parent != root.resolve():
                raise ValueError(f"skill pack {name!r} escapes {root}")
            src = cand
            break
        if src is None:
            raise ValueError(
                f"unknown skill pack {name!r} under {[str(r) for r in roots]}"
            )
        shutil.copytree(src, dest / name, dirs_exist_ok=True)
    return dest


# ---------------------------------------------------------------------------
# env + spec construction
# ---------------------------------------------------------------------------


def build_env(
    adapter: Any,
    *,
    cred: str,
    task_prompt: str,
    model_name: str,
    max_iters: int,
    system_prompt_extra: str | None = None,
    model_options: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Sandbox env for one harness config via the adapter contract."""
    env = adapter.env(
        gateway_url=GATEWAY_INTERNAL_URL,
        cred=cred,
        task_prompt=task_prompt,
        model=model_name,
        events_ingest_url=GATEWAY_INGEST_URL,
        max_iters=max_iters,
        system_prompt_extra=system_prompt_extra,
        model_options=model_options,
    )
    if timeout := os.environ.get("MINILOOP_LLM_TIMEOUT_SECONDS"):
        env["MINILOOP_LLM_TIMEOUT_SECONDS"] = timeout
    return env


def budgets_for(run: Run) -> dict[str, Any]:
    budgets = (run.config or {}).get("budgets") or {}
    # PR28 optional per-cell caps — absent (or stored null from an older
    # spec) means no per-sandbox limit. Both flow to the monitor; the token
    # cap additionally mints into each participant cred.
    sandbox_tokens = budgets.get("sandbox_token_budget")
    max_cost = budgets.get("max_cost_usd")
    return {
        "max_iters": int(budgets.get("max_iters", DEFAULT_MAX_ITERS)),
        "token_budget": int(budgets.get("token_budget", DEFAULT_TOKEN_BUDGET)),
        "wall_clock_seconds": int(
            budgets.get("wall_clock_seconds", DEFAULT_WALL_CLOCK_SECONDS)
        ),
        "sandbox_token_budget": int(sandbox_tokens) if sandbox_tokens else None,
        "max_cost_usd": float(max_cost) if max_cost else None,
        # Local-run pacing: when true the monitor bumps the cred once by
        # +50% on the first budget_warning (stretch — manual extends come
        # via POST /api/sandboxes/{id}/extend_budget).
        "auto_extend": bool(budgets.get("auto_extend", False)),
    }


def mint_sandbox_cred(
    *,
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    secret: str,
    budgets: dict[str, Any],
) -> str:
    """Participant cred: sandbox-scoped, token-capped, TTL > wall clock.

    Carries BOTH ceilings (PR28): ``max_tokens`` is the run-wide token
    budget shared with siblings, ``sandbox_max_tokens`` caps this one
    sandbox's own total — the gateway enforces both per request, so the
    per-cell cap can't be starved by one hot cell eating the run budget.
    """
    return mint_cred(
        run_id=run_id,
        sandbox_id=sandbox_id,
        secret=secret,
        ttl_seconds=int(budgets["wall_clock_seconds"]) + CRED_TTL_GRACE_SECONDS,
        max_tokens=int(budgets["token_budget"]),
        sandbox_max_tokens=(
            int(budgets["sandbox_token_budget"])
            if budgets.get("sandbox_token_budget")
            else None
        ),
    )


def build_spec(
    *,
    sandbox_id: uuid.UUID,
    run: Run,
    harness_config: dict[str, Any],
    runtime: SandboxRuntime,
    image: str,
    env: dict[str, str],
    seed_host_path: Path | None = None,
    task_prompt: str | None = None,
) -> SandboxSpec:
    """Assemble the SandboxSpec for one config (paths are spawning-process
    paths; the runtime translates them for ``docker run -v``).

    ``seed_host_path`` (PR24) is the run's materialized task-input tree —
    ``runtime.spawn`` copies it into the workspace before ``docker run``.
    """
    sid = str(sandbox_id)
    adapter = get_adapter(str(harness_config.get("adapter") or "miniloop"))
    task = {
        "task_prompt": task_prompt if task_prompt is not None else run.task_prompt,
        # PR14: per-cell model — same model the env/gateway wiring uses.
        "model": sandbox_model(harness_config, run.model_name),
        "gateway_url": GATEWAY_INTERNAL_URL,
        "cred": env.get("GATEWAY_CRED", ""),
        "events_ingest_url": GATEWAY_INGEST_URL,
        "max_iters": env.get("MAX_ITERS"),
        "system_prompt_extra": harness_config.get("system_prompt_extra"),
        "model_options": harness_config.get("model_options"),
    }
    launch = adapter.launch(task)
    return SandboxSpec(
        sandbox_id=sid,
        run_id=str(run.id),
        image=image,
        env=env,
        workspace_host_path=runtime.state_dir / sid / "workspace",
        skillpacks_host_path=runtime.state_dir / sid / "skillpacks",
        seed_host_path=seed_host_path,
        cmd=launch.get("cmd"),
    )


async def prepare_seed(
    *,
    run: Run,
    runtime: SandboxRuntime,
    settings: Any,
) -> seeds.PreparedSeed | None:
    """Materialize the run's ``task_inputs`` — the public-repo clone at a
    pinned ref, or the staged upload archive — under
    ``<data>/seeds/<run_id>/``. Per-run idempotent
    (``seeds.prepare_run_seed``), so sequential cells share one
    materialization; ``spec.seed_host_path`` then has ``runtime.spawn``
    copy the tree into each cell's workspace before its container starts.
    None for an unseeded run; SeedError on failure."""
    task_inputs = (run.config or {}).get("task_inputs") or None
    if not task_inputs:
        return None
    return await asyncio.to_thread(
        seeds.prepare_run_seed,
        run.id,
        task_inputs,
        seed_root=Path(runtime.state_dir).parent / "seeds",
        uploads=seeds.uploads_root(settings),
        git_runner=seeds.git_runner(
            float(
                getattr(
                    settings,
                    "SEED_GIT_TIMEOUT_SECONDS",
                    seeds.DEFAULT_GIT_TIMEOUT_SECONDS,
                )
            )
        ),
        max_bytes=int(
            getattr(settings, "SEED_MAX_BYTES", seeds.DEFAULT_SEED_MAX_BYTES)
        ),
        max_files=int(
            getattr(settings, "SEED_MAX_FILES", seeds.DEFAULT_SEED_MAX_FILES)
        ),
    )


# ---------------------------------------------------------------------------
# spawn_one — the per-config provisioning unit
# ---------------------------------------------------------------------------


def _load_run(session_factory: sessionmaker[Session], run_id: uuid.UUID) -> Run | None:
    with session_factory() as session:
        return session.get(Run, run_id)


def _sandbox_name(hc: dict[str, Any], sid: uuid.UUID) -> str:
    """Display name for a sandbox row (PR1 named harness configs).

    The submit form's optional config label wins; blank gets
    ``<adapter>-<sandbox short id>`` so same-adapter siblings stay
    distinguishable in the timeline filter, results matrix, and analytics.
    PR14: on multi-model runs the cell's ``model`` is appended
    (``<label> · <model>``) so same-config siblings on different models stay
    distinguishable everywhere the name is shown. PR27: trialed cells also
    get a `` · tN`` suffix so the N replicas of one cell stay
    distinguishable.
    """
    label = str(hc.get("name") or "").strip()
    if not label:
        adapter = str(hc.get("adapter") or hc.get("harness") or "miniloop")
        label = f"{adapter}-{str(sid)[:8]}"
    parts = [label]
    # sandboxes.name is String(255): keep the model/trial tails intact,
    # truncate the label side if the combination overflows.
    if model := str(hc.get("model") or "").strip():
        parts.append(model)
    # PR27: trialed cells get an unambiguous `` · tN`` suffix so siblings
    # sharing one config × model stay distinguishable everywhere the name
    # is shown (timeline filter, results matrix, analytics, artifacts).
    if idx := trial_index(hc):
        parts.append(f"t{idx}")
    suffix = "".join(f" · {p}" for p in parts[1:])
    if len(suffix) >= 255:
        return suffix[-255:]
    if len(label) + len(suffix) > 255:
        label = label[: 255 - len(suffix)]
    return label + suffix


def _insert_sandbox_row(
    session_factory: sessionmaker[Session],
    run_id: uuid.UUID,
    hc: dict[str, Any],
    *,
    status: str = "provisioning",
) -> uuid.UUID:
    """Insert the Sandbox row and COMMIT before spawn — event ingest must be
    able to reference the row as soon as the container starts emitting."""
    sid = uuid.uuid4()
    with session_factory() as session:
        session.add(
            Sandbox(
                id=sid,
                run_id=run_id,
                harness_config=dict(hc),
                status=status,
                name=_sandbox_name(hc, sid),
            )
        )
        session.commit()
    return sid


def queue_sandbox(
    session_factory: sessionmaker[Session],
    run_id: uuid.UUID,
    hc: dict[str, Any],
    *,
    cap: int,
) -> uuid.UUID:
    """Park a matrix cell BEFORE ``docker run`` on the local-provider cap.

    The Sandbox row exists (``status="queued"``) so the UI/queue show the
    cell waiting; no container is launched. ``sandbox_queued`` carries the
    FIFO position (``ahead`` = cells already parked); the paced watcher
    claims it via ``pacing.claim_queued_sandbox`` when a sibling's slot
    frees. Returns the queued sandbox id.
    """
    sid = _insert_sandbox_row(session_factory, run_id, hc, status="queued")
    with session_factory() as session:
        ahead = session.execute(
            select(func.count(Sandbox.id)).where(
                Sandbox.run_id == run_id,
                Sandbox.status == "queued",
                Sandbox.id != sid,
            )
        ).scalar_one()
        emit(
            session,
            run_id=run_id,
            sandbox_id=sid,
            event_type="checkpoint",
            payload={
                "stage": "sandbox_queued",
                "ahead": int(ahead),
                "cap": cap,
                "reason": "local-provider sandbox concurrency cap",
            },
        )
        session.commit()
    return sid


def _mark_spawn_failed(
    session_factory: sessionmaker[Session],
    *,
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    message: str,
) -> None:
    with session_factory() as session:
        sb = session.get(Sandbox, sandbox_id)
        if sb is not None and sb.status not in ("done", "failed"):
            try:
                state_machine.transition(session, sb, "failed")
            except state_machine.InvalidTransition:
                sb.status = "failed"
            sb.terminal_reason = "error"
            sb.finished_at = datetime.now(UTC)
        emit(
            session,
            run_id=run_id,
            sandbox_id=sandbox_id,
            event_type="error",
            payload={"stage": "spawn", "message": message},
        )
        session.commit()


def _mark_spawned(
    session_factory: sessionmaker[Session],
    *,
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    container_id: str,
    seed: seeds.PreparedSeed | None = None,
    seed_sha: str | None = None,
) -> None:
    with session_factory() as session:
        sb = session.get(Sandbox, sandbox_id)
        if sb is None:
            return
        sb.docker_container_id = container_id
        sb.started_at = datetime.now(UTC)
        if seed is not None:
            # PR24 — the identical-seed proof: every cell's harness_config
            # records the seed copy's content hash + its provenance, and a
            # `seed` checkpoint lands on the timeline. seed_sha comes from
            # the runtime's actual workspace copy (None only when a runtime
            # faked spawn skipped the copy — then the provenance still
            # records what was intended).
            seed_keys: dict[str, Any] = {"seed": seed.source}
            if seed_sha is not None:
                seed_keys["seed_sha"] = seed_sha
            sb.harness_config = {**(sb.harness_config or {}), **seed_keys}
            payload: dict[str, Any] = {
                "stage": "seed",
                "seed_sha": seed_sha,
                **seed.source,
            }
            if seed.warnings:
                payload["warnings"] = list(seed.warnings)
            emit(
                session,
                run_id=run_id,
                sandbox_id=sandbox_id,
                event_type="checkpoint",
                payload=payload,
            )
        try:
            state_machine.transition(session, sb, "running")
        except state_machine.InvalidTransition:
            sb.status = "running"
        session.commit()


async def spawn_one(
    *,
    session_factory: sessionmaker[Session],
    runtime: SandboxRuntime,
    run_id: uuid.UUID,
    harness_config: dict[str, Any],
    settings: Any,
    seed: seeds.PreparedSeed | None = None,
) -> uuid.UUID | None:
    """Provision + spawn ONE sandbox for ``harness_config``.

    Returns the sandbox UUID on success, ``None`` on failure (the Sandbox row
    is still created, marked ``failed``/``error`` — spawn failures are
    per-sandbox and never abort sibling configs).

    ``seed`` (PR24) is the run's materialized task-input tree — the
    lifecycle prepares it once before the cell loop via ``prepare_seed``
    and passes it down; a caller that omits it gets the same idempotent
    preparation here.

    DB helpers run on the event-loop thread; the file staging and the
    blocking ``docker run`` call are the only ``to_thread`` hops.
    """
    run = _load_run(session_factory, run_id)
    if run is None:
        log.error("spawn_one: run %s not found", run_id)
        return None
    budgets = budgets_for(run)

    sid = _insert_sandbox_row(session_factory, run_id, harness_config)
    return await launch(
        session_factory=session_factory,
        runtime=runtime,
        run=run,
        budgets=budgets,
        sandbox_id=sid,
        harness_config=harness_config,
        settings=settings,
        seed=seed,
    )


async def launch(
    *,
    session_factory: sessionmaker[Session],
    runtime: SandboxRuntime,
    run: Run,
    budgets: dict[str, Any],
    sandbox_id: uuid.UUID,
    harness_config: dict[str, Any],
    settings: Any,
    seed: seeds.PreparedSeed | None = None,
    task_prompt: str | None = None,
) -> uuid.UUID | None:
    """The post-insert spawn pipeline shared by ``spawn_one`` and
    ``spawn_queued``: stage packs → mem gate → cred/env/spec →
    ``docker run`` → mark running. On failure the row lands
    ``failed``/``error`` and None is returned — never raises.

    ``task_prompt`` overrides ``run.task_prompt`` for this one cell — a
    follow-up turn (orchestrator/followup.py) launches with its own prompt
    on a workspace seeded from the previous turn's artifact."""
    sid = sandbox_id
    run_id = run.id
    try:
        adapter = get_adapter(str(harness_config.get("adapter") or "miniloop"))

        if seed is None:
            seed = await prepare_seed(run=run, runtime=runtime, settings=settings)

        # Stage ONLY the selected packs (real copies under the state dir —
        # bind-mountable and per-sandbox isolated). The staged dir IS the
        # spec's skillpacks_host_path (build_spec derives it from state_dir).
        packs = list(harness_config.get("skill_packs") or [])
        await asyncio.to_thread(
            stage_skillpacks,
            packs,
            runtime.state_dir / str(sid) / "skillpacks",
            source_root=settings.SKILLPACKS_DIR,
            # User-imported packs live under the data tree (F11) — second
            # search root so they're stageable exactly like vendored ones.
            extra_roots=(imported_root(settings),),
        )

        # PR15 pacing: gate `docker run` on host memory headroom — at 8
        # configs, launching every sandbox at once can OOM the host/VM that
        # also hosts the model. Bounded wait; a timeout fails THIS sandbox
        # like any other spawn failure — and collapses siblings' waits to a
        # single probe, so pressure can't hold the run for N×cap.
        headroom = await pacing.wait_for_headroom(
            session_factory=session_factory,
            run_id=run_id,
            sandbox_id=sid,
            settings=settings,
        )
        if not headroom:
            _mark_spawn_failed(
                session_factory,
                run_id=run_id,
                sandbox_id=sid,
                message=(
                    "spawn deferred: host memory stayed below "
                    "SPAWN_MIN_FREE_MEM_MB past SPAWN_MEM_WAIT_SECONDS"
                ),
            )
            return None

        cred = mint_sandbox_cred(
            run_id=run_id,
            sandbox_id=sid,
            secret=settings.GATEWAY_CRED_SECRET,
            budgets=budgets,
        )
        # PR14: the cell's model overrides run.model_name — the harness env
        # (MODEL_NAME / adapter config) AND the launch task agree on it.
        model = sandbox_model(harness_config, run.model_name)
        env = build_env(
            adapter,
            cred=cred,
            task_prompt=task_prompt if task_prompt is not None else run.task_prompt,
            model_name=model,
            max_iters=budgets["max_iters"],
            system_prompt_extra=harness_config.get("system_prompt_extra"),
            # PR27: per-config model knobs — the adapter maps the keys it
            # supports and ignores the rest (submit already warned).
            model_options=harness_config.get("model_options"),
        )
        # Adapter-declared image wins (Phase 2.5: each CLI harness ships its
        # own image); miniloop and adapters without an ``image`` key keep the
        # configured SANDBOX_IMAGE so evaluator/dev overrides still apply.
        spec = build_spec(
            sandbox_id=sid,
            run=run,
            harness_config=harness_config,
            runtime=runtime,
            image=adapter_image(adapter, settings.SANDBOX_IMAGE),
            env=env,
            seed_host_path=seed.path if seed is not None else None,
            task_prompt=task_prompt,
        )

        result = await asyncio.to_thread(runtime.spawn, spec)
        _mark_spawned(
            session_factory,
            run_id=run_id,
            sandbox_id=sid,
            container_id=result.container_id,
            seed=seed,
            seed_sha=result.seed_sha,
        )
        log.info("spawn_one: sandbox %s -> %s", sid, result.container_name)
        return sid
    except Exception as exc:
        log.exception("spawn_one: sandbox %s failed", sid)
        # A container may already be running (spawn returned but the
        # _mark_spawned write failed, or docker created then errored) — no
        # monitor will ever watch a failed row, so reap it best-effort.
        try:
            await asyncio.to_thread(runtime.remove, str(sid))
        except Exception:
            log.debug("spawn_one: no container to remove for %s", sid, exc_info=True)
        _mark_spawn_failed(
            session_factory,
            run_id=run_id,
            sandbox_id=sid,
            message=f"{type(exc).__name__}: {exc}",
        )
        return None


async def spawn_queued(
    *,
    session_factory: sessionmaker[Session],
    runtime: SandboxRuntime,
    run: Run,
    budgets: dict[str, Any],
    sandbox_id: uuid.UUID,
    settings: Any,
    seed: seeds.PreparedSeed | None = None,
) -> uuid.UUID | None:
    """Launch a cell parked on the local-provider cap.

    ``pacing.claim_queued_sandbox`` already flipped the row
    ``queued → provisioning`` (and emitted ``sandbox_dequeued``) — the
    Sandbox row + harness_config persisted at queue time, so this just
    reads them back and runs the identical launch pipeline as a
    first-pass spawn (staging, the SPAWN_MEM_* memory gate, cred mint,
    ``docker run``). Returns the sandbox id on success, None on failure
    (row lands ``failed``/``error`` — the slot frees and the watcher
    promotes the next queued cell).
    """
    with session_factory() as session:
        sb = session.get(Sandbox, sandbox_id)
        hc = dict(sb.harness_config) if sb is not None else None
    if hc is None:
        log.error("spawn_queued: sandbox %s not found", sandbox_id)
        return None
    return await launch(
        session_factory=session_factory,
        runtime=runtime,
        run=run,
        budgets=budgets,
        sandbox_id=sandbox_id,
        harness_config=hc,
        settings=settings,
        seed=seed,
    )
