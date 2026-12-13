"""Run pacing (PR15) — submission queue + memory-aware spawn scheduling.

Two mechanisms:

1. **Submission queue.** One run holds the execution slot at a time; an
   approval landing while another run is active — or already queued — parks
   in ``queued`` and promotes FIFO when the slot frees. The queue IS the
   ``runs.status`` column (no in-memory state), so it survives api restarts;
   ``runner.startup_sweep`` re-kicks promotion on boot.

   - :func:`place_run` — approve-time placement (``"queued"`` |
     ``"provisioning"``), called inside the approve handler's session.
   - :func:`claim_next_queued` — atomic check+promote of the oldest queued
     run in one committed session; the caller starts its lifecycle task on
     a non-None return.

   Queue order is ``started_at`` (approval time — the approve handler sets
   it before commit) falling back to ``created_at``. Every check and the
   claiming transition run synchronously inside a single session on the
   one api event loop, so two placements/claims can't interleave.

2. **Memory-aware spawning.** ``spawn_one`` awaits
   :func:`wait_for_headroom` just before ``docker run`` — at 8 harness
   configs, launching every sandbox at once can OOM the host/VM that also
   hosts the model. Pressure is probed by :func:`read_host_memory`
   (``/proc/meminfo`` → ``os.sysconf`` → ``docker info`` + ``docker
   stats``); an unreadable probe disables the gate (logged, proceed). The
   wait is capped by ``SPAWN_MEM_WAIT_SECONDS`` — an expired wait fails
   THAT sandbox like any spawn failure, so sustained pressure can't hang a
   run forever. A recorded ``spawn_mem_timeout`` also fails later configs
   in the SAME run fast (one probe each): fresh per-config caps would let
   sustained pressure hold the run's single execution slot for N×cap.

3. **Local-provider sandbox cap.** When EVERY participant model on a run
   resolves to a local provider (``LOCAL_PROVIDERS`` — all of its cells
   share the one host's model server), concurrently-active sandboxes are
   capped at ``SANDBOX_MAX_CONCURRENT_LOCAL`` (default 2, 0/unset = off).
   Cells past the cap are parked as ``Sandbox.status="queued"`` BEFORE
   ``docker run`` and promote FIFO — oldest ``sandbox_queued`` checkpoint
   first — when a sibling goes terminal
   (:func:`claim_queued_sandbox`, driven by the lifecycle's paced
   watcher). The spawn memory gate still applies at promotion.

Pacing ``checkpoint`` events make the queue visible on the run timeline:
``run_queued`` / ``run_dequeued`` at run scope and ``spawn_mem_wait`` /
``spawn_mem_release`` / ``spawn_mem_timeout`` at sandbox scope — plus
``sandbox_queued`` / ``sandbox_dequeued`` for the local-run cap.
"""

from __future__ import annotations

import asyncio
import fnmatch
import json as _json
import logging
import os
import re
import subprocess
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from db.models import Event, Run, Sandbox
from gateway.bedrock_connection import is_bedrock_model

from . import state_machine
from .events import emit
from .matrix import run_models

log = logging.getLogger(__name__)

#: Run statuses that hold the single execution slot.
ACTIVE_RUN_STATES: tuple[str, ...] = ("provisioning", "running", "evaluating")
#: Statuses that block a new approval from starting immediately.
BLOCKING_RUN_STATES: tuple[str, ...] = (*ACTIVE_RUN_STATES, "queued")

#: Sandbox statuses that hold one local-pacing slot — the cell's container
#: either exists or is being launched/torn down. ``queued`` cells hold no
#: slot (that IS the queue) and terminal cells have released theirs.
ACTIVE_SANDBOX_STATES: tuple[str, ...] = ("provisioning", "running", "terminating")

#: Providers that share the one local model server — an all-local run's
#: cells contend on the same host's Ollama, so their parallelism is
#: throttled by ``SANDBOX_MAX_CONCURRENT_LOCAL``.
LOCAL_PROVIDERS: frozenset[str] = frozenset({"ollama"})

#: Cadence for re-emitting ``spawn_mem_wait`` while a spawn stays parked —
#: often enough that the timeline shows the wait is live, sparse enough to
#: not flood the append-only events table.
_MEM_WAIT_HEARTBEAT_SECONDS = 60.0

_PROC_MEMINFO = Path("/proc/meminfo")


def _now() -> datetime:
    return datetime.now(UTC)


def _aware(dt: datetime | None) -> datetime | None:
    """SQLite returns naive datetimes; treat them as UTC."""
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=UTC)


# ---------------------------------------------------------------------------
# run queue
# ---------------------------------------------------------------------------


def max_concurrent_runs() -> int:
    """How many runs may hold an execution slot at once
    (``RUN_MAX_CONCURRENT``, default 1 — the single-host behaviour). Raise
    it when sandboxes schedule onto a cluster (``SANDBOX_BACKEND=kubernetes``)
    and the model provider can serve the parallel load."""
    try:
        from api.config import get_settings

        return max(1, int(getattr(get_settings(), "RUN_MAX_CONCURRENT", 1) or 1))
    except Exception:  # noqa: BLE001 — settings unavailable => safe default
        return 1


def place_run(session: Session, run: Run) -> str:
    """Approve-time placement: park ``run`` behind blocking work or start it.

    Blocking = any other run holding the execution slot (``provisioning`` /
    ``running`` / ``evaluating``) or already parked (``queued``) — checking
    queued runs too preserves FIFO when an approval lands between a run
    finishing and the promotion claim. Emits ``run_queued`` when parked.
    Caller owns the commit. Returns the placed status.
    """
    active = int(
        session.scalar(
            select(func.count(Run.id)).where(
                Run.id != run.id, Run.status.in_(ACTIVE_RUN_STATES)
            )
        )
        or 0
    )
    parked = int(
        session.scalar(
            select(func.count(Run.id)).where(
                Run.id != run.id, Run.status == "queued"
            )
        )
        or 0
    )
    # Park behind queued runs (FIFO) or when every slot is taken.
    ahead = active + parked if parked or active >= max_concurrent_runs() else 0
    if ahead:
        state_machine.transition(session, run, "queued")
        emit(
            session,
            run_id=run.id,
            event_type="checkpoint",
            payload={
                "stage": "run_queued",
                "ahead": int(ahead),
                "reason": "another run holds the execution slot",
            },
        )
        return "queued"
    state_machine.transition(session, run, "provisioning")
    return "provisioning"


def claim_next_queued(session_factory: sessionmaker[Session]) -> uuid.UUID | None:
    """Promote the oldest queued run when the execution slot is free.

    The check and the ``queued → provisioning`` transition happen inside one
    committed session — the status flip IS the claim, so a second caller can
    never promote the same run. Returns the promoted run's id (caller starts
    its lifecycle task), ``None`` when the slot is taken or the queue empty.
    """
    with session_factory() as session:
        active = session.scalar(
            select(func.count(Run.id)).where(Run.status.in_(ACTIVE_RUN_STATES))
        )
        if int(active or 0) >= max_concurrent_runs():
            return None
        nxt = session.execute(
            select(Run)
            .where(Run.status == "queued")
            .order_by(Run.started_at.asc().nulls_last(), Run.created_at.asc())
            .limit(1)
        ).scalar_one_or_none()
        if nxt is None:
            return None
        nxt_id = nxt.id
        queued_seconds = None
        started = _aware(nxt.started_at)
        if started is not None:
            queued_seconds = max(0.0, (_now() - started).total_seconds())
        state_machine.transition(session, nxt, "provisioning")
        emit(
            session,
            run_id=nxt_id,
            event_type="checkpoint",
            payload={"stage": "run_dequeued", "queued_seconds": queued_seconds},
        )
        session.commit()
        return nxt_id


# ---------------------------------------------------------------------------
# host memory probes
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class MemReading:
    """One memory-pressure sample; ``source`` records which probe produced it."""

    available_bytes: int
    total_bytes: int
    source: str  # proc_meminfo | sysconf | docker_stats


def _proc_meminfo(path: Path = _PROC_MEMINFO) -> MemReading | None:
    """Linux host/VM memory via procfs — also right inside containers, where
    /proc reflects the host kernel (or the Docker Desktop VM, which is the
    scope sandboxes share)."""
    try:
        fields: dict[str, int] = {}
        for line in path.read_text().splitlines():
            key, _, rest = line.partition(":")
            parts = rest.split()
            if parts and parts[0].isdigit():
                fields[key.strip()] = int(parts[0]) * 1024  # kB -> bytes
    except OSError:
        return None
    total = fields.get("MemTotal", 0)
    available = fields.get("MemAvailable")
    if total <= 0 or available is None:
        return None
    return MemReading(available, total, "proc_meminfo")


def _sysconf() -> MemReading | None:
    """POSIX sysconf fallback (SC_AVPHYS_PAGES is absent on macOS -> None)."""
    try:
        page_size = int(os.sysconf("SC_PAGE_SIZE"))
        total = page_size * int(os.sysconf("SC_PHYS_PAGES"))
        available = page_size * int(os.sysconf("SC_AVPHYS_PAGES"))
    except (ValueError, OSError, AttributeError):
        return None
    if total <= 0 or available < 0:
        return None
    return MemReading(available, total, "sysconf")


_SIZE_UNITS = {
    "B": 1,
    "KB": 1000,
    "MB": 1000**2,
    "GB": 1000**3,
    "TB": 1000**4,
    "KIB": 1024,
    "MIB": 1024**2,
    "GIB": 1024**3,
    "TIB": 1024**4,
    "PIB": 1024**5,
}
_SIZE_RE = re.compile(r"^\s*(\d+(?:\.\d+)?)\s*([A-Za-z]+)?\s*$")


def _parse_docker_size(text: str) -> int | None:
    """Parse a docker human size (``"1.5GiB"``, ``"300MiB"``, ``"512B"``)."""
    m = _SIZE_RE.match(text)
    if not m:
        return None
    mult = _SIZE_UNITS.get((m.group(2) or "B").upper())
    if mult is None:
        return None
    return int(float(m.group(1)) * mult)


def _docker_cli(args: list[str], *, timeout: float) -> str | None:
    try:
        proc = subprocess.run(
            ["docker", *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return proc.stdout if proc.returncode == 0 else None


def _docker_stats() -> MemReading | None:
    """Memory as the docker daemon sees it: ``docker info`` MemTotal minus
    summed ``docker stats`` container usage.

    Misses non-container host usage (it under-reports pressure, never over),
    so it is the last-resort probe — its real niche is a host-run api on
    Docker Desktop, where /proc and SC_AVPHYS_PAGES don't exist but the VM
    total is exactly the pool sandboxes compete for.
    """
    total_out = _docker_cli(["info", "--format", "{{.MemTotal}}"], timeout=10.0)
    if total_out is None:
        return None
    try:
        total = int(float(total_out.strip()))
    except ValueError:
        return None
    if total <= 0:
        return None
    stats_out = _docker_cli(
        ["stats", "--no-stream", "--format", "{{.MemUsage}}"], timeout=30.0
    )
    if stats_out is None:
        # Usage unreadable -> no reading at all; reporting "all free" would
        # be the dangerous lie under pressure.
        return None
    used = 0
    for line in stats_out.splitlines():
        usage = _parse_docker_size(line.split("/", maxsplit=1)[0])
        if usage:
            used += usage
    return MemReading(max(total - used, 0), total, "docker_stats")


def read_host_memory() -> MemReading | None:
    """First successful probe in the chain; ``None`` when none can read."""
    for probe in (_proc_meminfo, _sysconf, _docker_stats):
        try:
            reading = probe()
        except Exception:
            log.debug("mem probe %s failed", probe.__name__, exc_info=True)
            continue
        if reading is not None:
            return reading
    return None


# ---------------------------------------------------------------------------
# spawn memory gate
# ---------------------------------------------------------------------------


def _gate_event(
    session_factory: sessionmaker[Session],
    *,
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    stage: str,
    **fields: Any,
) -> None:
    """Commit one pacing checkpoint; event failures must never block a spawn."""
    try:
        with session_factory() as session:
            emit(
                session,
                run_id=run_id,
                sandbox_id=sandbox_id,
                event_type="checkpoint",
                payload={"stage": stage, **fields},
            )
            session.commit()
    except Exception:
        log.exception("pacing: could not emit %s event", stage)


def _mb(nbytes: int | None) -> float | None:
    return None if nbytes is None else round(nbytes / (1024 * 1024), 1)


def _prior_mem_timeout(
    session_factory: sessionmaker[Session], run_id: uuid.UUID
) -> bool:
    """True when a sibling spawn already hit the wait cap for this run.

    The ``spawn_mem_timeout`` checkpoint IS the record (committed by
    ``_gate_event`` before the caller sees False). An event-read failure
    degrades to the full-cap wait rather than blocking or fast-failing a
    spawn on an observability problem.
    """
    try:
        with session_factory() as session:
            payloads = session.execute(
                select(Event.payload).where(
                    Event.run_id == run_id, Event.type == "checkpoint"
                )
            ).scalars().all()
    except Exception:
        log.exception("pacing: could not check prior mem timeouts")
        return False
    return any((p or {}).get("stage") == "spawn_mem_timeout" for p in payloads)


async def wait_for_headroom(
    *,
    session_factory: sessionmaker[Session],
    run_id: uuid.UUID,
    sandbox_id: uuid.UUID,
    settings: Any,
    mem_reader: Any | None = None,
) -> bool:
    """Wait until host memory headroom >= ``SPAWN_MIN_FREE_MEM_MB``.

    ``mem_reader`` is injectable for tests (defaults to
    :func:`read_host_memory`). Returns True to proceed with the spawn —
    including when the gate is disabled (min free <= 0) or the host memory
    is unreadable — and False when ``SPAWN_MEM_WAIT_SECONDS`` elapsed under
    continuous pressure. Once a sibling spawn in the same run has timed out
    the cap collapses to a single probe — remaining configs fail fast under
    continuing pressure instead of each burning a fresh full wait.
    """
    min_free = int(getattr(settings, "SPAWN_MIN_FREE_MEM_MB", 0) or 0) * 1024 * 1024
    if min_free <= 0:
        return True
    reader = mem_reader if mem_reader is not None else read_host_memory
    poll = max(float(getattr(settings, "SPAWN_MEM_POLL_SECONDS", 5.0)), 0.05)
    wait_cap = float(getattr(settings, "SPAWN_MEM_WAIT_SECONDS", 3600.0))
    if _prior_mem_timeout(session_factory, run_id):
        wait_cap = 0.0

    started = time.monotonic()
    last_emit = started
    waiting = False
    while True:
        try:
            reading = await asyncio.to_thread(reader)
        except Exception:
            log.exception("pacing: mem probe raised; proceeding ungated")
            reading = None
        now = time.monotonic()
        elapsed = now - started

        if reading is None or reading.available_bytes >= min_free:
            if waiting:
                _gate_event(
                    session_factory,
                    run_id=run_id,
                    sandbox_id=sandbox_id,
                    stage="spawn_mem_release",
                    waited_seconds=round(elapsed, 1),
                    available_mb=_mb(
                        None if reading is None else reading.available_bytes
                    ),
                )
            return True

        if elapsed >= wait_cap:
            _gate_event(
                session_factory,
                run_id=run_id,
                sandbox_id=sandbox_id,
                stage="spawn_mem_timeout",
                waited_seconds=round(elapsed, 1),
                required_mb=_mb(min_free),
                available_mb=_mb(reading.available_bytes),
            )
            return False

        if not waiting or now - last_emit >= _MEM_WAIT_HEARTBEAT_SECONDS:
            waiting = True
            last_emit = now
            _gate_event(
                session_factory,
                run_id=run_id,
                sandbox_id=sandbox_id,
                stage="spawn_mem_wait",
                waited_seconds=round(elapsed, 1),
                required_mb=_mb(min_free),
                available_mb=_mb(reading.available_bytes),
                source=reading.source,
            )
        else:
            log.info(
                "pacing: spawn %s parked on memory (%.0fMiB free < %.0fMiB)",
                sandbox_id,
                reading.available_bytes / (1024 * 1024),
                min_free / (1024 * 1024),
            )
        await asyncio.sleep(poll)


# ---------------------------------------------------------------------------
# local-provider sandbox cap (queue before docker run)
# ---------------------------------------------------------------------------


def _provider_routes(raw: str) -> dict[str, str]:
    """Best-effort ``PROVIDER_ROUTES`` parse — invalid JSON degrades to
    ``{}`` (mirror of ``api.modelcheck._provider_routes``, which mirrors
    ``gateway.config.Settings.provider_routes``)."""
    try:
        parsed = _json.loads((raw or "").strip() or "{}")
    except ValueError:
        return {}
    if not isinstance(parsed, dict):
        return {}
    return {str(k): str(v) for k, v in parsed.items()}


def provider_for_model(settings: Any, model: str) -> str:
    """Which provider serves ``model`` — mirror of
    ``api.modelcheck._provider_for_model`` (itself a mirror of
    ``gateway.config.Settings.provider_for_model``): ``PROVIDER_ROUTES``
    globs in declaration order, first match wins; local-name globs (no
    ``/``) never swallow a ``vendor/model`` id; ``UPSTREAM_PROVIDER`` is
    the fallback."""
    if is_bedrock_model(model):
        return "bedrock"
    lowered = str(model or "").lower()
    namespaced = "/" in lowered
    for glob, provider in _provider_routes(
        getattr(settings, "PROVIDER_ROUTES", "") or ""
    ).items():
        pattern = glob.lower()
        if namespaced and "/" not in pattern:
            continue
        if fnmatch.fnmatchcase(lowered, pattern):
            return provider
    return getattr(settings, "UPSTREAM_PROVIDER", "ollama") or "ollama"


def run_is_local(settings: Any, run: Run) -> bool:
    """True when EVERY participant model on the run routes to a local
    provider (``LOCAL_PROVIDERS``). Participants = the run's model list
    plus any per-config ``model`` pins (``matrix.run_models``) — one
    remote cell means mixed contention and the cap does not apply."""
    models = run_models(run.config, run.model_name)
    return all(
        provider_for_model(settings, m) in LOCAL_PROVIDERS for m in models
    ) if models else False


def local_sandbox_cap(settings: Any, run: Run) -> int:
    """The concurrency cap for this run's sandboxes.

    ``SANDBOX_MAX_CONCURRENT_LOCAL`` unset/≤0 disables pacing entirely.
    Otherwise the cap applies ONLY when the run is all-local — a run
    hitting hosted providers gets no benefit from throttling local
    container startup (its cells aren't swapping one model server).
    """
    cap = int(getattr(settings, "SANDBOX_MAX_CONCURRENT_LOCAL", 0) or 0)
    if cap <= 0:
        return 0
    return cap if run_is_local(settings, run) else 0


def active_sandbox_count(
    session_factory: sessionmaker[Session], run_id: uuid.UUID
) -> int:
    """Cells currently holding a pacing slot (provisioning/running/terminating)."""
    with session_factory() as session:
        return int(
            session.scalar(
                select(func.count(Sandbox.id)).where(
                    Sandbox.run_id == run_id,
                    Sandbox.status.in_(ACTIVE_SANDBOX_STATES),
                )
            )
            or 0
        )


def queued_sandbox_count(
    session_factory: sessionmaker[Session], run_id: uuid.UUID
) -> int:
    """Cells parked pre-``docker run`` on the local cap."""
    with session_factory() as session:
        return int(
            session.scalar(
                select(func.count(Sandbox.id)).where(
                    Sandbox.run_id == run_id, Sandbox.status == "queued"
                )
            )
            or 0
        )


def _oldest_queued_sandbox(
    session: Session, run_id: uuid.UUID
) -> tuple[Sandbox, datetime | None] | None:
    """The first-parked queued cell: FIFO order = insertion order of its
    ``sandbox_queued`` checkpoint (Event.id is monotonic per insert)."""
    row = session.execute(
        select(Sandbox, Event.ts)
        .join(Event, Event.sandbox_id == Sandbox.id)
        .where(
            Sandbox.run_id == run_id,
            Sandbox.status == "queued",
            Event.type == "checkpoint",
            Event.payload["stage"].as_string() == "sandbox_queued",
        )
        .order_by(Event.id)
        .limit(1)
    ).first()
    return (row[0], row[1]) if row else None


def claim_queued_sandbox(
    session_factory: sessionmaker[Session],
    run_id: uuid.UUID,
    *,
    cap: int,
) -> uuid.UUID | None:
    """Promote the oldest queued sandbox when a pacing slot is free.

    The slot check and the ``queued → provisioning`` transition happen in
    one committed session — the status flip IS the claim, so duplicate
    calls can't promote the same cell. Returns the promoted sandbox id —
    the caller then launches it (``provision.spawn_queued``, mem gate
    included) and starts its monitor — ``None`` when the cap is still
    full or the queue is empty.
    """
    with session_factory() as session:
        active = session.scalar(
            select(func.count(Sandbox.id)).where(
                Sandbox.run_id == run_id,
                Sandbox.status.in_(ACTIVE_SANDBOX_STATES),
            )
        )
        if int(active or 0) >= cap:
            return None
        row = _oldest_queued_sandbox(session, run_id)
        if row is None:
            return None
        sb, queued_ts = row
        sid = sb.id
        queued_seconds = None
        ts = _aware(queued_ts)
        if ts is not None:
            queued_seconds = max(0.0, (_now() - ts).total_seconds())
        state_machine.transition(session, sb, "provisioning")
        emit(
            session,
            run_id=run_id,
            sandbox_id=sid,
            event_type="checkpoint",
            payload={
                "stage": "sandbox_dequeued",
                "queued_seconds": queued_seconds,
                "cap": cap,
            },
        )
        session.commit()
        return sid
