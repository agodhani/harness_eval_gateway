"""F9 — run analytics endpoint tests (GET /api/runs/{id}/analytics).

Same sqlite + session-seeding pattern as test_results.py: Run/Sandbox/Event
rows are written straight through the session factory, then the TestClient
hits the endpoint.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from api.deps import get_session_factory
from api.pricing import PRICE_TABLE, estimate_cost_usd
from db.models import Base, Event, Run, Sandbox, Score

T0 = datetime(2026, 1, 1, 12, 0, 0, tzinfo=UTC)


@pytest.fixture()
def session_factory() -> sessionmaker[Session]:
    sf = get_session_factory()
    Base.metadata.create_all(sf.kw["bind"])
    return sf


def _ev(
    run_id,
    *,
    sandbox_id=None,
    source="harness",
    type_,
    ts=None,
    payload=None,
) -> Event:
    return Event(
        run_id=run_id,
        sandbox_id=sandbox_id,
        source=source,
        type=type_,
        ts=ts or T0,
        payload=payload or {},
    )


@pytest.fixture()
def analytics_run(session_factory: sessionmaker[Session]):
    """Run (model qwen3:8b → local $0 default) + 2 sandboxes + mixed events.

    sb1: 2 llm_responses (in 100+200, out 40+60, latency 500/1500),
    tool_calls shell×2 + write_file×1, 1 skill_invocation, 1 shell_command,
    1 file_op, 1 test_execution, 1 error, run_started/terminal_state markers —
    then an eval boundary + judge-side llm_response + judge-side error that
    must NOT count.
    sb2: 1 llm_response only.
    """
    s = session_factory()
    try:
        run = Run(
            task_prompt="build 2048",
            model_name="qwen3:8b",
            config={"evaluator_model": "gpt-4o"},
            status="done",
        )
        s.add(run)
        s.flush()
        sb1 = Sandbox(
            run_id=run.id,
            name="with-superpowers",
            harness_config={"adapter": "miniloop", "skill_packs": ["superpowers"]},
            status="done",
            terminal_reason="agent_done",
        )
        sb2 = Sandbox(
            run_id=run.id,
            harness_config={"adapter": "miniloop", "skill_packs": []},
            status="failed",
            terminal_reason=None,  # filled in from terminal_state event
        )
        s.add_all([sb1, sb2])
        s.flush()

        def resp(
            sb, ts, prompt, completion, latency, model="qwen3:8b",
            source="gateway", ttft=None, tps=None,
        ):
            payload = {
                "model": model,
                "usage": {
                    "prompt_tokens": prompt,
                    "completion_tokens": completion,
                    "total_tokens": prompt + completion,
                },
                "latency_ms": latency,
                "total_ms": latency,
                "http_status": 200,
            }
            # PR30 speed fields ride only when present — events predating
            # them contribute no sample (sb2 stays uninstrumented on purpose).
            if ttft is not None:
                payload["ttft_ms"] = ttft
            if tps is not None:
                payload["tokens_per_sec"] = tps
            return _ev(
                run.id,
                sandbox_id=sb.id,
                source=source,
                type_="llm_response",
                ts=ts,
                payload=payload,
            )

        s.add_all(
            [
                # ---- sb1 participant phase (t0 .. t0+9min) ----
                _ev(run.id, sandbox_id=sb1.id, type_="run_started", ts=T0,
                    payload={"model": "qwen3:8b"}),
                resp(sb1, T0 + timedelta(minutes=1), 100, 40, 500,
                     ttft=100, tps=80.0),
                _ev(run.id, sandbox_id=sb1.id, type_="tool_call",
                    ts=T0 + timedelta(minutes=2), payload={"name": "shell"}),
                _ev(run.id, sandbox_id=sb1.id, type_="shell_command",
                    ts=T0 + timedelta(minutes=2, seconds=1),
                    payload={"command": "ls", "exit_code": 0}),
                _ev(run.id, sandbox_id=sb1.id, type_="tool_call",
                    ts=T0 + timedelta(minutes=3), payload={"name": "shell"}),
                _ev(run.id, sandbox_id=sb1.id, type_="tool_call",
                    ts=T0 + timedelta(minutes=4), payload={"name": "write_file"}),
                _ev(run.id, sandbox_id=sb1.id, type_="file_op",
                    ts=T0 + timedelta(minutes=4, seconds=1),
                    payload={"op": "write", "path": "/w/app.py", "bytes": 10}),
                _ev(run.id, sandbox_id=sb1.id, type_="skill_invocation",
                    ts=T0 + timedelta(minutes=5),
                    payload={"name": "superpowers/brainstorming"}),
                _ev(run.id, sandbox_id=sb1.id, type_="test_execution",
                    ts=T0 + timedelta(minutes=6),
                    payload={"command": "pytest", "exit_code": 1}),
                _ev(run.id, sandbox_id=sb1.id, type_="error",
                    ts=T0 + timedelta(minutes=7),
                    payload={"message": "flaky"}),
                resp(sb1, T0 + timedelta(minutes=8), 200, 60, 1500,
                     ttft=300, tps=40.0),
                _ev(run.id, sandbox_id=sb1.id, type_="terminal_state",
                    ts=T0 + timedelta(minutes=9),
                    payload={"terminal_state": "agent_done", "iters": 9}),
                # ---- sb1 evaluator phase (judge, gpt-4o creds on sb1) ----
                _ev(run.id, sandbox_id=sb1.id, source="evaluator",
                    type_="checkpoint", ts=T0 + timedelta(minutes=20),
                    payload={"phase": "eval_started"}),
                resp(sb1, T0 + timedelta(minutes=21), 1000, 90, 800,
                     model="gpt-4o", ttft=50, tps=112.5),
                _ev(run.id, sandbox_id=sb1.id, source="evaluator",
                    type_="error", ts=T0 + timedelta(minutes=21, seconds=30),
                    payload={"message": "judge timeout"}),
                _ev(run.id, sandbox_id=sb1.id, source="evaluator",
                    type_="checkpoint", ts=T0 + timedelta(minutes=22),
                    payload={"phase": "eval_scored"}),
                # ---- sb2 participant phase ----
                _ev(run.id, sandbox_id=sb2.id, type_="run_started", ts=T0),
                resp(sb2, T0 + timedelta(minutes=1), 50, 25, 300),
                _ev(run.id, sandbox_id=sb2.id, type_="terminal_state",
                    ts=T0 + timedelta(minutes=2),
                    payload={"terminal_state": "timeout", "iters": 50}),
                # run-level event (no sandbox) — must not leak in
                _ev(run.id, source="orchestrator", type_="checkpoint",
                    ts=T0, payload={"stage": "rubric_approved"}),
            ]
        )
        s.commit()
        return {"run_id": run.id, "sb1": sb1.id, "sb2": sb2.id}
    finally:
        s.close()


def _get(client: TestClient, run_id, **params) -> dict:
    resp = client.get(f"/api/runs/{run_id}/analytics", params=params)
    assert resp.status_code == 200
    return resp.json()


def test_analytics_shape_and_defaults(client: TestClient, analytics_run) -> None:
    body = _get(client, analytics_run["run_id"])
    assert body["run_id"] == str(analytics_run["run_id"])
    assert body["model_name"] == "qwen3:8b"
    # PR14: no ?price_model= → auto mode (None); each sandbox carries its
    # own resolved rate in SandboxAnalytics.price_model.
    assert body["price_model"] is None
    assert body["price_table"]["qwen3:8b"]["local"] is True
    assert set(body["price_table"]) == set(PRICE_TABLE)
    assert len(body["sandboxes"]) == 2


def test_per_sandbox_aggregation(client: TestClient, analytics_run) -> None:
    body = _get(client, analytics_run["run_id"])
    sb1 = next(x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb1"]))

    assert sb1["status"] == "done"
    assert sb1["terminal_reason"] == "agent_done"
    assert sb1["name"] == "with-superpowers"  # PR1: persisted name surfaced
    assert sb1["label"] == "miniloop · superpowers"  # legacy derived label kept
    assert sb1["llm_turns"] == 2
    assert sb1["tokens"] == {"input": 300, "output": 100, "cache_read": 0, "total": 400}
    assert sb1["latency_ms"]["avg"] == pytest.approx(1000.0)
    assert sb1["latency_ms"]["p95"] == 1500.0
    assert sb1["latency_ms"]["max"] == 1500.0
    assert sb1["tool_calls"] == {
        "total": 3,
        "by_tool": {"shell": 2, "write_file": 1},
    }
    assert sb1["skill_calls"] == {
        "total": 1,
        "by_skill": {"superpowers/brainstorming": 1},
    }
    assert sb1["shell_commands"] == 1
    assert sb1["file_ops"] == 1
    assert sb1["test_executions"] == 1
    assert sb1["errors"] == 1
    # run_started @t0 → terminal_state @t0+9m (judge events excluded)
    assert sb1["wall_clock_seconds"] == pytest.approx(540.0)


def test_speed_metrics_per_sandbox_and_model_rollup(
    client: TestClient, analytics_run
) -> None:
    """PR30: ttft stats + avg tok/s roll up per cell and per model.

    Hand-worked oracles on sb1's two participant responses (ttft 100/300,
    tok/s 80/40): avg = mean; p95 = nearest-rank → the larger sample. The
    judge-phase response (ttft 50, tok/s 112.5) must NOT leak into
    participant stats — it lands on the evaluator side of the boundary.
    """
    body = _get(client, analytics_run["run_id"])
    sb1 = next(x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb1"]))
    assert sb1["ttft_ms"] == {"avg": 200.0, "p95": 300.0, "max": 300.0}
    assert sb1["avg_tokens_per_sec"] == pytest.approx(60.0)

    # sb2's response predates the speed fields → stats stay null, not a
    # phantom-zero average.
    sb2 = next(x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb2"]))
    assert sb2["ttft_ms"] == {"avg": None, "p95": None, "max": None}
    assert sb2["avg_tokens_per_sec"] is None

    # Model rollup (single-model run): same samples pooled across cells —
    # sb2 contributes no ttft sample, so the model stats equal sb1's.
    (model_row,) = body["models"]
    assert model_row["model"] == "qwen3:8b"
    assert model_row["ttft_ms"] == {"avg": 200.0, "p95": 300.0, "max": 300.0}
    assert model_row["avg_tokens_per_sec"] == pytest.approx(60.0)

    # Cell rollup (PR27) pools the same samples per config × model group —
    # sb1's cell shows the speed axis, sb2's uninstrumented cell stays
    # null rather than reporting phantom zeros.
    sup = _cell(body, "miniloop · superpowers")
    assert sup["ttft_ms"] == {"avg": 200.0, "p95": 300.0, "max": 300.0}
    assert sup["avg_tokens_per_sec"] == pytest.approx(60.0)
    bare = _cell(body, "miniloop")
    assert bare["ttft_ms"] == {"avg": None, "p95": None, "max": None}
    assert bare["avg_tokens_per_sec"] is None


def test_cached_replay_stays_off_the_speed_axis(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """A cache replay's ttft_ms is the store's lookup time (~ms), not
    model speed — like the nulled tokens_per_sec it must not sample the
    comparison stats, and its latency_ms is the same serve-time on the
    same chart. Oracle: only the live call's 120ms counts (the
    pre-fix read would average in the 2ms replay → ~61ms), and a
    cache-only lane reports null stats rather than an ~3ms "instant"
    first-byte time."""
    s = session_factory()
    try:
        run = Run(
            task_prompt="x", model_name="qwen3:8b", config={}, status="done"
        )
        s.add(run)
        s.flush()
        live = Sandbox(
            run_id=run.id, harness_config={"adapter": "miniloop"}, status="done"
        )
        replay = Sandbox(
            run_id=run.id, harness_config={"adapter": "miniloop"}, status="done"
        )
        s.add_all([live, replay])
        s.flush()

        def resp(sb, ts, latency, ttft, tps, cached=False):
            payload = {
                "usage": {
                    "prompt_tokens": 10,
                    "completion_tokens": 5,
                    "total_tokens": 15,
                },
                "latency_ms": latency,
                "ttft_ms": ttft,
                "tokens_per_sec": tps,
                "http_status": 200,
            }
            if cached:
                payload["cached"] = True
            return _ev(
                run.id,
                sandbox_id=sb.id,
                type_="llm_response",
                ts=ts,
                payload=payload,
            )

        s.add_all(
            [
                resp(live, T0, 500, 120, 10.0),
                resp(live, T0 + timedelta(seconds=1), 2, 2, None, cached=True),
                resp(replay, T0, 3, 3, None, cached=True),
            ]
        )
        s.commit()
        run_id, live_id, replay_id = run.id, live.id, replay.id
    finally:
        s.close()

    body = _get(client, run_id)
    rows = {r["sandbox_id"]: r for r in body["sandboxes"]}
    live_row = rows[str(live_id)]
    # replays still count as traffic — just not as measured speed
    assert live_row["llm_turns"] == 2
    assert live_row["latency_ms"] == {
        "avg": 500.0,
        "p95": 500.0,
        "max": 500.0,
    }
    assert live_row["ttft_ms"] == {"avg": 120.0, "p95": 120.0, "max": 120.0}
    assert live_row["avg_tokens_per_sec"] == pytest.approx(10.0)
    replay_row = rows[str(replay_id)]
    assert replay_row["latency_ms"] == {"avg": None, "p95": None, "max": None}
    assert replay_row["ttft_ms"] == {"avg": None, "p95": None, "max": None}
    assert replay_row["avg_tokens_per_sec"] is None
    # sibling site: the pooled model rollup excludes the replay too
    (model_row,) = body["models"]
    assert model_row["latency_ms"] == {
        "avg": 500.0,
        "p95": 500.0,
        "max": 500.0,
    }
    assert model_row["ttft_ms"] == {"avg": 120.0, "p95": 120.0, "max": 120.0}
    assert model_row["avg_tokens_per_sec"] == pytest.approx(10.0)


def test_malformed_speed_fields_do_not_poison_stats(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """Speed fields bypass ingest normalization, so the sampling guards
    them: negative latency/ttft and a bool or negative tok/s are dropped
    rather than dragging avg/p95/max below zero. Non-finite floats can't
    appear here — Postgres JSONB rejects ``Infinity``/``NaN`` at insert,
    so the persisted malformed axis is type confusion and negatives.
    Oracle: only the sane response's values appear in every stat."""
    s = session_factory()
    try:
        run = Run(
            task_prompt="x", model_name="qwen3:8b", config={}, status="done"
        )
        s.add(run)
        s.flush()
        sb = Sandbox(
            run_id=run.id, harness_config={"adapter": "miniloop"}, status="done"
        )
        s.add(sb)
        s.flush()

        def resp(ts, latency, ttft, tps):
            return _ev(
                run.id,
                sandbox_id=sb.id,
                type_="llm_response",
                ts=ts,
                payload={
                    "usage": {
                        "prompt_tokens": 10,
                        "completion_tokens": 5,
                        "total_tokens": 15,
                    },
                    "latency_ms": latency,
                    "ttft_ms": ttft,
                    "tokens_per_sec": tps,
                    "http_status": 200,
                },
            )

        s.add_all(
            [
                resp(T0, -500, -5, -3.0),
                resp(T0 + timedelta(seconds=1), 400, 90, 25.0),
                resp(T0 + timedelta(seconds=2), 600, 110, True),
            ]
        )
        s.commit()
        run_id = run.id
    finally:
        s.close()

    body = _get(client, run_id)
    (row,) = body["sandboxes"]
    assert row["llm_turns"] == 3
    assert row["latency_ms"] == {"avg": 500.0, "p95": 600.0, "max": 600.0}
    assert row["ttft_ms"] == {"avg": 100.0, "p95": 110.0, "max": 110.0}
    assert row["avg_tokens_per_sec"] == pytest.approx(25.0)


def test_terminal_reason_falls_back_to_event(
    client: TestClient, analytics_run
) -> None:
    body = _get(client, analytics_run["run_id"])
    sb2 = next(x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb2"]))
    assert sb2["terminal_reason"] == "timeout"  # row NULL → event-derived
    assert sb2["llm_turns"] == 1
    assert sb2["tokens"]["total"] == 75
    assert sb2["wall_clock_seconds"] == pytest.approx(120.0)
    assert sb2["evaluator"] is None


def test_evaluator_phase_split_out(client: TestClient, analytics_run) -> None:
    """Judge traffic (same sandbox_id, post eval_started) is reported under
    ``evaluator``, not folded into participant metrics."""
    body = _get(client, analytics_run["run_id"])
    sb1 = next(x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb1"]))
    assert sb1["evaluator"] is not None
    assert sb1["evaluator"]["llm_turns"] == 1
    assert sb1["evaluator"]["tokens"]["input"] == 1000
    assert sb1["evaluator"]["tokens"]["output"] == 90
    assert sb1["evaluator"]["errors"] == 1
    # judge priced at evaluator_model gpt-4o: (1000*2.5 + 90*10)/1e6 = 0.0034
    assert sb1["evaluator"]["estimated_cost_usd"] == pytest.approx(0.0034)
    # participant metrics unaffected
    assert sb1["llm_turns"] == 2
    assert sb1["tokens"]["input"] == 300


def test_cost_estimate_price_model_param(client: TestClient, analytics_run) -> None:
    body = _get(client, analytics_run["run_id"], price_model="gpt-4o")
    assert body["price_model"] == "gpt-4o"
    sb1 = next(x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb1"]))
    expected = estimate_cost_usd(
        PRICE_TABLE["gpt-4o"], input_tokens=300, output_tokens=100
    )
    # (300*2.5 + 100*10)/1e6 = 0.00175
    assert expected == pytest.approx(0.00175)
    assert sb1["estimated_cost_usd"] == pytest.approx(expected)


def test_default_cost_is_zero_for_local_model(
    client: TestClient, analytics_run
) -> None:
    body = _get(client, analytics_run["run_id"])
    for sb in body["sandboxes"]:
        assert sb["estimated_cost_usd"] == 0.0


def test_unlisted_model_is_unpriced_not_fallback_priced(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """PR21: a model absent from PRICE_TABLE must not be billed at another
    model's rate — price_model/estimated_cost_usd come back null."""
    s = session_factory()
    try:
        run = Run(task_prompt="x", model_name="mystery-model", config={}, status="running")
        s.add(run)
        s.flush()
        sb = Sandbox(
            run_id=run.id, harness_config={"adapter": "miniloop"}, status="running"
        )
        s.add(sb)
        s.flush()
        s.add(
            _ev(
                run.id,
                sandbox_id=sb.id,
                type_="llm_response",
                ts=T0,
                payload={
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50,
                              "total_tokens": 150},
                    "latency_ms": 10,
                },
            )
        )
        s.commit()
        run_id = run.id
    finally:
        s.close()
    body = _get(client, run_id)
    # PR14 auto mode: response price_model is None; the sandbox reports
    # unpriced rather than the first table entry's rate.
    assert body["price_model"] is None
    (row,) = body["sandboxes"]
    assert row["model"] == "mystery-model"
    assert row["price_model"] is None
    assert row["estimated_cost_usd"] is None
    (model_row,) = body["models"]
    assert model_row["price_model"] is None
    assert model_row["estimated_cost_usd"] is None
    # an explicit ?price_model= still reprices the unlisted model uniformly
    body = _get(client, run_id, price_model="gpt-4o")
    (row,) = body["sandboxes"]
    assert row["price_model"] == "gpt-4o"
    assert row["estimated_cost_usd"] == pytest.approx(
        estimate_cost_usd(PRICE_TABLE["gpt-4o"], input_tokens=100, output_tokens=50)
    )


def test_unknown_price_model_422(client: TestClient, analytics_run) -> None:
    resp = client.get(
        f"/api/runs/{analytics_run['run_id']}/analytics",
        params={"price_model": "not-a-model"},
    )
    assert resp.status_code == 422


def test_analytics_404(client: TestClient) -> None:
    assert client.get(f"/api/runs/{uuid.uuid4()}/analytics").status_code == 404


def test_zero_event_run_returns_zeros(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    s = session_factory()
    try:
        run = Run(task_prompt="empty", model_name="gpt-4o-mini", config={})
        s.add(run)
        s.flush()
        sb = Sandbox(
            run_id=run.id, harness_config={"adapter": "miniloop"}, status="provisioning"
        )
        s.add(sb)
        s.commit()
        run_id, sb_id = run.id, sb.id
    finally:
        s.close()

    body = _get(client, run_id)
    assert body["price_model"] is None  # PR14 auto mode
    (sb,) = body["sandboxes"]
    assert sb["sandbox_id"] == str(sb_id)
    assert sb["price_model"] == "gpt-4o-mini"  # run's model, in the table
    assert sb["model"] == "gpt-4o-mini"
    assert sb["llm_turns"] == 0
    assert sb["tokens"] == {"input": 0, "output": 0, "cache_read": 0, "total": 0}
    assert sb["latency_ms"] == {"avg": None, "p95": None, "max": None}
    assert sb["tool_calls"] == {"total": 0, "by_tool": {}}
    assert sb["skill_calls"] == {"total": 0, "by_skill": {}}
    assert sb["shell_commands"] == 0
    assert sb["file_ops"] == 0
    assert sb["test_executions"] == 0
    assert sb["errors"] == 0
    assert sb["wall_clock_seconds"] == 0.0
    assert sb["estimated_cost_usd"] == 0.0
    assert sb["evaluator"] is None


# ---------------------------------------------------------------------------
# PR14 — multi-model matrix: per-sandbox model + compare-by-model rollup
# ---------------------------------------------------------------------------


@pytest.fixture()
def multimodel_run(session_factory: sessionmaker[Session]):
    """Run on qwen3:8b + gpt-4o (config.models), 2 configs × 2 models = 4
    sandboxes — each cell's harness_config carries its ``model``."""
    s = session_factory()
    try:
        run = Run(
            task_prompt="compare models",
            model_name="qwen3:8b",
            config={
                "models": ["qwen3:8b", "gpt-4o"],
                "evaluator_model": "gpt-4o-mini",
            },
            status="done",
        )
        s.add(run)
        s.flush()
        sbs = []
        for model in ("qwen3:8b", "gpt-4o"):
            for adapter, packs in (("miniloop", []), ("codex", ["superpowers"])):
                sbs.append(
                    Sandbox(
                        run_id=run.id,
                        name=f"{adapter}-{model}",
                        harness_config={
                            "adapter": adapter,
                            "skill_packs": packs,
                            "model": model,
                        },
                        status="done",
                        terminal_reason="agent_done",
                    )
                )
        s.add_all(sbs)
        s.flush()
        # one llm_response per sandbox: qwen cells 100/50, gpt-4o cells 200/100
        for sb in sbs:
            model = sb.harness_config["model"]
            pin, pout = (100, 50) if model == "qwen3:8b" else (200, 100)
            s.add(
                _ev(
                    run.id,
                    sandbox_id=sb.id,
                    type_="llm_response",
                    ts=T0,
                    payload={
                        "model": model,
                        "usage": {
                            "prompt_tokens": pin,
                            "completion_tokens": pout,
                            "total_tokens": pin + pout,
                        },
                        "latency_ms": 100,
                    },
                )
            )
        s.commit()
        return {"run_id": run.id, "sandboxes": {sb.id: sb for sb in sbs}}
    finally:
        s.close()


def _model_rollup(body: dict, model: str) -> dict:
    return next(m for m in body["models"] if m["model"] == model)


def test_multimodel_sandbox_fields(client: TestClient, multimodel_run) -> None:
    body = _get(client, multimodel_run["run_id"])
    assert body["price_model"] is None  # auto per-model pricing
    by_model = {}
    for sb in body["sandboxes"]:
        by_model.setdefault(sb["model"], []).append(sb)
        # label carries the model on multi-model cells
        assert sb["model"] in sb["label"]
        # per-sandbox price key = its own model when listed
        assert sb["price_model"] == sb["model"]
    assert set(by_model) == {"qwen3:8b", "gpt-4o"}
    assert len(by_model["qwen3:8b"]) == 2
    assert len(by_model["gpt-4o"]) == 2


def test_multimodel_rollup_aggregation(client: TestClient, multimodel_run) -> None:
    body = _get(client, multimodel_run["run_id"])
    assert [m["model"] for m in body["models"]] == ["qwen3:8b", "gpt-4o"]

    qwen = _model_rollup(body, "qwen3:8b")
    assert qwen["sandbox_count"] == 2
    assert qwen["llm_turns"] == 2
    assert qwen["tokens"]["input"] == 200  # 2 cells × 100
    assert qwen["tokens"]["output"] == 100
    # qwen3:8b is local → $0 even in auto mode
    assert qwen["price_model"] == "qwen3:8b"
    assert qwen["estimated_cost_usd"] == 0.0

    gpt = _model_rollup(body, "gpt-4o")
    assert gpt["sandbox_count"] == 2
    assert gpt["tokens"]["input"] == 400  # 2 cells × 200
    # gpt-4o rate: (400*2.5 + 200*10)/1e6 = 0.003
    assert gpt["estimated_cost_usd"] == pytest.approx(0.003)
    assert gpt["price_model"] == "gpt-4o"


def test_multimodel_uniform_repricing(client: TestClient, multimodel_run) -> None:
    """?price_model= reprices every cell AND the rollup uniformly."""
    body = _get(client, multimodel_run["run_id"], price_model="claude-opus-4.1")
    assert body["price_model"] == "claude-opus-4.1"
    for sb in body["sandboxes"]:
        assert sb["price_model"] == "claude-opus-4.1"
    for m in body["models"]:
        assert m["price_model"] == "claude-opus-4.1"
    # qwen rollup repriced at opus rates: (200*15 + 100*75)/1e6 = 0.0105
    qwen = _model_rollup(body, "qwen3:8b")
    assert qwen["estimated_cost_usd"] == pytest.approx(0.0105)


def test_multimodel_unlisted_model_is_unpriced(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """PR21: a participant model absent from PRICE_TABLE reports
    price_model/estimated_cost_usd null in auto mode — the run's resolved
    rate is NOT used as a stand-in."""
    s = session_factory()
    try:
        run = Run(
            task_prompt="x",
            model_name="mystery-a",
            config={"models": ["mystery-a", "mystery-b"]},
            status="done",
        )
        s.add(run)
        s.flush()
        sb = Sandbox(
            run_id=run.id,
            harness_config={"adapter": "miniloop", "model": "mystery-b"},
            status="done",
        )
        s.add(sb)
        s.flush()
        s.add(
            _ev(
                run.id,
                sandbox_id=sb.id,
                type_="llm_response",
                ts=T0,
                payload={
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50,
                              "total_tokens": 150},
                    "latency_ms": 10,
                },
            )
        )
        s.commit()
        run_id = run.id
    finally:
        s.close()
    body = _get(client, run_id)
    (row,) = [x for x in body["sandboxes"] if x["model"] == "mystery-b"]
    assert row["price_model"] is None
    assert row["estimated_cost_usd"] is None
    # rollup only contains models that have sandboxes
    assert [m["model"] for m in body["models"]] == ["mystery-b"]
    assert body["models"][0]["estimated_cost_usd"] is None


# ---------------------------------------------------------------------------
# F13 — cross-run trends (GET /api/analytics/runs)
# ---------------------------------------------------------------------------


@pytest.fixture()
def trend_runs(session_factory: sessionmaker[Session]):
    """Two scored runs for cross-run aggregation.

    run_old (T0): qwen3:8b (local → $0 auto-price), 1 sandbox, participant
    tokens 100/50, one overall score 8 → mean 8; 200-char prompt (truncated
    to 120 in the response).
    run_new (T0+1d): gpt-4o, judge claude-sonnet-4.5, 2 sandboxes —
    participant turns 3 (in 900 / out 300), 1 error, judge turn 1
    (1000/200) + 1 judge error; overall scores 6 + 4 → mean 5 (a
    code_quality row must not pollute the mean).
    """
    s = session_factory()
    try:
        old = Run(
            task_prompt="old run " + "x" * 200,
            model_name="qwen3:8b",
            config={},
            status="done",
            created_at=T0,
        )
        new = Run(
            task_prompt="new run — build 2048",
            model_name="gpt-4o",
            config={"evaluator_model": "claude-sonnet-4.5"},
            status="evaluating",
            created_at=T0 + timedelta(days=1),
        )
        s.add_all([old, new])
        s.flush()
        sb_old = Sandbox(
            run_id=old.id, harness_config={"adapter": "miniloop"}, status="done"
        )
        sb_new1 = Sandbox(
            run_id=new.id, harness_config={"adapter": "miniloop"}, status="done"
        )
        sb_new2 = Sandbox(
            run_id=new.id, harness_config={"adapter": "codex"}, status="failed"
        )
        s.add_all([sb_old, sb_new1, sb_new2])
        s.flush()

        def resp(sb, ts, prompt, completion, source="gateway"):
            return _ev(
                new.id if sb.run_id == new.id else old.id,
                sandbox_id=sb.id,
                source=source,
                type_="llm_response",
                ts=ts,
                payload={
                    "usage": {
                        "prompt_tokens": prompt,
                        "completion_tokens": completion,
                        "total_tokens": prompt + completion,
                    },
                    "latency_ms": 500,
                },
            )

        t1 = T0 + timedelta(days=1)
        s.add_all(
            [
                # old run: participant only
                resp(sb_old, T0 + timedelta(minutes=1), 100, 50),
                # new run: sb_new1 participant ×2, then judge boundary + traffic
                resp(sb_new1, t1 + timedelta(minutes=1), 200, 100),
                resp(sb_new1, t1 + timedelta(minutes=2), 300, 50),
                _ev(new.id, sandbox_id=sb_new1.id, source="evaluator",
                    type_="checkpoint", ts=t1 + timedelta(minutes=10),
                    payload={"phase": "eval_started"}),
                resp(sb_new1, t1 + timedelta(minutes=11), 1000, 200),
                _ev(new.id, sandbox_id=sb_new1.id, type_="error",
                    ts=t1 + timedelta(minutes=12),
                    payload={"message": "judge boom"}),
                # sb_new2 participant ×1 + an error
                resp(sb_new2, t1 + timedelta(minutes=1), 400, 150),
                _ev(new.id, sandbox_id=sb_new2.id, type_="error",
                    ts=t1 + timedelta(minutes=2), payload={"message": "boom"}),
            ]
        )
        s.add_all(
            [
                Score(sandbox_id=sb_old.id, dimension="overall", score=8.0,
                      rationale="good"),
                Score(sandbox_id=sb_new1.id, dimension="overall", score=6.0,
                      rationale="ok"),
                Score(sandbox_id=sb_new2.id, dimension="overall", score=4.0,
                      rationale="weak"),
                Score(sandbox_id=sb_new1.id, dimension="code_quality",
                      score=7.0, rationale="fine"),
            ]
        )
        s.commit()
        return {"old": old.id, "new": new.id}
    finally:
        s.close()


def _trend_point(body: dict, run_id) -> dict:
    return next(p for p in body["points"] if p["run_id"] == str(run_id))


def test_trends_shape_and_newest_first(
    client: TestClient, trend_runs
) -> None:
    # limit=100 so every session run fits — points arrive newest-first.
    body = client.get("/api/analytics/runs", params={"limit": 100}).json()
    assert body["price_model"] is None  # auto mode → per-run pricing
    assert set(body["price_table"]) == set(PRICE_TABLE)
    ids = [p["run_id"] for p in body["points"]]
    assert len(ids) == len(set(ids))  # one point per run
    assert ids.index(str(trend_runs["new"])) < ids.index(str(trend_runs["old"]))


def test_trends_point_aggregation(client: TestClient, trend_runs) -> None:
    body = client.get("/api/analytics/runs", params={"limit": 100}).json()
    pt = _trend_point(body, trend_runs["new"])

    assert pt["status"] == "evaluating"
    assert pt["model_name"] == "gpt-4o"
    assert pt["evaluator_model"] == "claude-sonnet-4.5"
    assert pt["task_prompt"] == "new run — build 2048"
    assert pt["sandbox_count"] == 2
    assert pt["llm_turns"] == 3
    assert pt["tokens"] == {
        "input": 900,
        "output": 300,
        "cache_read": 0,
        "total": 1200,
    }
    assert pt["errors"] == 1
    # judge phase split out at eval_started
    assert pt["evaluator_llm_turns"] == 1
    assert pt["evaluator_tokens"]["total"] == 1200
    assert pt["evaluator_errors"] == 1
    # auto pricing: run model gpt-4o is listed → its own rate
    assert pt["price_model"] == "gpt-4o"
    # (900*2.5 + 300*10)/1e6 = 0.00525
    assert pt["estimated_cost_usd"] == pytest.approx(
        estimate_cost_usd(PRICE_TABLE["gpt-4o"], input_tokens=900, output_tokens=300)
    )
    # judge priced at claude-sonnet-4.5: (1000*3 + 200*15)/1e6 = 0.006
    assert pt["evaluator_cost_usd"] == pytest.approx(0.006)
    # mean of overall scores 6 + 4; the code_quality row must not count
    assert pt["mean_overall_score"] == pytest.approx(5.0)


def test_trends_auto_pricing_uses_each_runs_model(
    client: TestClient, trend_runs
) -> None:
    body = client.get("/api/analytics/runs", params={"limit": 100}).json()
    old = _trend_point(body, trend_runs["old"])
    assert old["price_model"] == "qwen3:8b"  # local → $0
    assert old["estimated_cost_usd"] == 0.0
    assert old["evaluator_cost_usd"] == 0.0
    assert old["sandbox_count"] == 1
    assert old["llm_turns"] == 1
    assert old["mean_overall_score"] == pytest.approx(8.0)
    assert len(old["task_prompt"]) == 120  # truncated server-side


def test_trends_uniform_repricing(client: TestClient, trend_runs) -> None:
    body = client.get(
        "/api/analytics/runs", params={"limit": 100, "price_model": "claude-opus-4.1"}
    ).json()
    assert body["price_model"] == "claude-opus-4.1"
    for pt in body["points"]:
        assert pt["price_model"] == "claude-opus-4.1"
    old = _trend_point(body, trend_runs["old"])
    # (100*15 + 50*75)/1e6 = 0.00525 — even the local-model run reprices
    assert old["estimated_cost_usd"] == pytest.approx(0.00525)


def test_trends_unknown_price_model_422(client: TestClient, trend_runs) -> None:
    resp = client.get("/api/analytics/runs", params={"price_model": "nope"})
    assert resp.status_code == 422


def test_trends_limit_bounds(client: TestClient, trend_runs) -> None:
    body = client.get("/api/analytics/runs", params={"limit": 1}).json()
    assert len(body["points"]) == 1
    assert client.get("/api/analytics/runs", params={"limit": 0}).status_code == 422
    assert client.get("/api/analytics/runs", params={"limit": 101}).status_code == 422


def test_trends_run_without_scores_has_null_mean(
    client: TestClient, analytics_run
) -> None:
    body = client.get("/api/analytics/runs", params={"limit": 100}).json()
    pt = _trend_point(body, analytics_run["run_id"])
    assert pt["mean_overall_score"] is None
    assert pt["sandbox_count"] == 2


def test_trends_multimodel_prices_each_cell_at_its_own_rate(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """PR14: auto pricing buckets participant tokens per cell model — a
    multi-model run must not be single-rated at model_name's price."""
    s = session_factory()
    try:
        run = Run(
            task_prompt="multi-model",
            model_name="qwen3:8b",  # local — $0 if used as the run's single rate
            config={"models": ["qwen3:8b", "gpt-4o"]},
            status="done",
        )
        s.add(run)
        s.flush()
        sbs = [
            Sandbox(
                run_id=run.id,
                harness_config={"adapter": "miniloop", "model": model},
                status="done",
            )
            for model in ("qwen3:8b", "gpt-4o")
        ]
        s.add_all(sbs)
        s.flush()
        for sb in sbs:
            s.add(
                _ev(
                    run.id,
                    sandbox_id=sb.id,
                    type_="llm_response",
                    ts=T0,
                    payload={
                        "usage": {
                            "prompt_tokens": 100,
                            "completion_tokens": 50,
                            "total_tokens": 150,
                        },
                        "latency_ms": 10,
                    },
                )
            )
        s.commit()
        run_id = run.id
    finally:
        s.close()

    body = client.get("/api/analytics/runs", params={"limit": 100}).json()
    pt = _trend_point(body, run_id)
    # only the gpt-4o cell bills: (100*2.5 + 50*10)/1e6 = 0.00075 — the
    # qwen3:8b (local) and gpt-4o cells are NOT averaged at one rate
    assert pt["estimated_cost_usd"] == pytest.approx(0.00075)
    # mixed per-model rates → no single price key honestly applies
    assert pt["price_model"] is None

    # explicit ?price_model= still reprices every cell uniformly
    body = client.get(
        "/api/analytics/runs",
        params={"limit": 100, "price_model": "gpt-4o-mini"},
    ).json()
    pt = _trend_point(body, run_id)
    assert pt["price_model"] == "gpt-4o-mini"
    # 2 cells × (100*0.15 + 50*0.6)/1e6 = 0.00009
    assert pt["estimated_cost_usd"] == pytest.approx(0.00009)


def test_trends_unlisted_model_point_is_unpriced(
    client: TestClient, session_factory: sessionmaker[Session]
) -> None:
    """PR21: a run whose cells ran unlisted models reports a null cost —
    the unknown share can't be totalled at a guessed rate. Judge traffic on
    an unlisted evaluator model is likewise null."""
    s = session_factory()
    try:
        run = Run(
            task_prompt="unpriced",
            model_name="mystery-model",
            config={"evaluator_model": "mystery-judge"},
            status="done",
        )
        s.add(run)
        s.flush()
        sb = Sandbox(
            run_id=run.id,
            harness_config={"adapter": "miniloop"},
            status="done",
        )
        s.add(sb)
        s.flush()
        s.add(
            _ev(
                run.id,
                sandbox_id=sb.id,
                type_="llm_response",
                ts=T0,
                payload={
                    "usage": {"prompt_tokens": 100, "completion_tokens": 50,
                              "total_tokens": 150},
                    "latency_ms": 10,
                },
            )
        )
        # judge-phase traffic (post eval_started) on the same sandbox
        s.add(
            _ev(
                run.id,
                sandbox_id=sb.id,
                source="evaluator",
                type_="checkpoint",
                ts=T0 + timedelta(minutes=5),
                payload={"phase": "eval_started"},
            )
        )
        s.add(
            _ev(
                run.id,
                sandbox_id=sb.id,
                type_="llm_response",
                ts=T0 + timedelta(minutes=6),
                payload={
                    "usage": {"prompt_tokens": 200, "completion_tokens": 20,
                              "total_tokens": 220},
                    "latency_ms": 10,
                },
            )
        )
        s.commit()
        run_id = run.id
    finally:
        s.close()

    body = client.get("/api/analytics/runs", params={"limit": 100}).json()
    pt = _trend_point(body, run_id)
    assert pt["price_model"] is None
    assert pt["estimated_cost_usd"] is None
    assert pt["evaluator_cost_usd"] is None

    # explicit ?price_model= reprices participant AND judge traffic uniformly
    body = client.get(
        "/api/analytics/runs",
        params={"limit": 100, "price_model": "gpt-4o"},
    ).json()
    pt = _trend_point(body, run_id)
    assert pt["price_model"] == "gpt-4o"
    assert pt["estimated_cost_usd"] == pytest.approx(
        estimate_cost_usd(PRICE_TABLE["gpt-4o"], input_tokens=100, output_tokens=50)
    )
    assert pt["evaluator_cost_usd"] == pytest.approx(
        estimate_cost_usd(PRICE_TABLE["gpt-4o"], input_tokens=200, output_tokens=20)
    )


# ---------------------------------------------------------------------------
# Cross-source tool-call mix (CLI harness lanes) + empty_workspace flag
# ---------------------------------------------------------------------------


@pytest.fixture()
def mixed_signal_run(session_factory: sessionmaker[Session]):
    """One run whose sandboxes each carry a different event mix — exercises
    the layered tool-call aggregation:
    - sb_hook: pi/claude-style lane — tool_result (hook) + shell_command /
      file_op translations of the SAME calls (no proxy double counting).
    - sb_mixed: tool_call + tool_result names overlapping — per-name max.
    - sb_coarse: codex/aider-style lane — only shell_command/file_op/
      test_execution events; proxies fold into the mix.
    - sb_empty: monitor flagged an empty workspace.
    """
    s = session_factory()
    try:
        run = Run(task_prompt="build", model_name="qwen3:8b", config={}, status="done")
        s.add(run)
        s.flush()
        sbs = {}
        for key, adapter in (
            ("hook", "pi"),
            ("mixed", "claude_code"),
            ("coarse", "codex"),
            ("empty", "pi"),
        ):
            sb = Sandbox(
                run_id=run.id,
                harness_config={"adapter": adapter},
                status="done",
                terminal_reason="harness_complete",
            )
            s.add(sb)
            sbs[key] = sb
        s.flush()

        evs: list[Event] = []
        # sb_hook: 5 bash + 2 read calls — stream gave shell_command×5 /
        # file_op×2, the extension gave tool_result for every call.
        for i in range(5):
            evs.append(_ev(run.id, sandbox_id=sbs["hook"].id, type_="shell_command",
                           ts=T0 + timedelta(minutes=i), payload={"command": "ls", "tool": "bash"}))
            evs.append(_ev(run.id, sandbox_id=sbs["hook"].id, type_="tool_result",
                           ts=T0 + timedelta(minutes=i, seconds=1),
                           source="harness",
                           payload={"name": "bash", "is_error": False, "via": "hook"}))
        for i in range(2):
            evs.append(_ev(run.id, sandbox_id=sbs["hook"].id, type_="file_op",
                           ts=T0 + timedelta(minutes=10 + i),
                           payload={"op": "read", "tool": "read"}))
            evs.append(_ev(run.id, sandbox_id=sbs["hook"].id, type_="tool_result",
                           ts=T0 + timedelta(minutes=10 + i, seconds=1),
                           payload={"name": "read", "via": "hook"}))

        # sb_mixed: 1 WebSearch tool_call (stream) + tool_results for it and
        # other tools (hook covers every call → dedup per name).
        evs.append(_ev(run.id, sandbox_id=sbs["mixed"].id, type_="tool_call",
                       ts=T0, payload={"name": "WebSearch"}))
        for name, n in (("WebSearch", 1), ("Bash", 4), ("Read", 2)):
            for _ in range(n):
                evs.append(_ev(run.id, sandbox_id=sbs["mixed"].id, type_="tool_result",
                               ts=T0, payload={"name": name, "via": "hook"}))

        # sb_coarse: no per-tool events at all — coarse activity only.
        for i in range(4):
            evs.append(_ev(run.id, sandbox_id=sbs["coarse"].id, type_="shell_command",
                           ts=T0 + timedelta(minutes=i),
                           payload={"command": f"cmd{i}", "exit_code": 0}))
        for i in range(2):
            evs.append(_ev(run.id, sandbox_id=sbs["coarse"].id, type_="file_op",
                           ts=T0 + timedelta(minutes=5 + i),
                           payload={"status": "completed", "paths": [f"f{i}.py"]}))
        evs.append(_ev(run.id, sandbox_id=sbs["coarse"].id, type_="test_execution",
                       ts=T0 + timedelta(minutes=8),
                       payload={"command": "pytest", "exit_code": 0}))

        # sb_empty: monitor's empty-workspace markers (finalized payload +
        # dedicated warning checkpoint).
        evs.append(_ev(run.id, sandbox_id=sbs["empty"].id, type_="shell_command",
                       ts=T0, payload={"command": "ls"}))
        evs.append(_ev(run.id, sandbox_id=sbs["empty"].id, source="orchestrator",
                       type_="checkpoint", ts=T0 + timedelta(minutes=1),
                       payload={"stage": "empty_workspace", "severity": "warning"}))
        evs.append(_ev(run.id, sandbox_id=sbs["empty"].id, source="orchestrator",
                       type_="checkpoint", ts=T0 + timedelta(minutes=1),
                       payload={"stage": "sandbox_finalized",
                                "terminal_reason": "harness_complete",
                                "empty_workspace": True}))
        s.add_all(evs)
        s.commit()
        return {"run_id": run.id, "sbs": {k: sb.id for k, sb in sbs.items()}}
    finally:
        s.close()


def _row(body: dict, sandbox_id) -> dict:
    return next(x for x in body["sandboxes"] if x["sandbox_id"] == str(sandbox_id))


def test_tool_result_events_feed_tool_mix(
    client: TestClient, mixed_signal_run
) -> None:
    """Hook-sourced tool_result counts by tool name — the pi/claude lane's
    mix is non-zero and does NOT double-count its translated shell/file rows."""
    body = _get(client, mixed_signal_run["run_id"])
    row = _row(body, mixed_signal_run["sbs"]["hook"])
    assert row["tool_calls"] == {"total": 7, "by_tool": {"bash": 5, "read": 2}}
    # the same calls still report under their own counters
    assert row["shell_commands"] == 5
    assert row["file_ops"] == 2


def test_tool_call_and_tool_result_dedup_per_name(
    client: TestClient, mixed_signal_run
) -> None:
    """A call that produced both a stream tool_call AND a hook tool_result
    counts once — per-name the larger count wins, names union."""
    body = _get(client, mixed_signal_run["run_id"])
    row = _row(body, mixed_signal_run["sbs"]["mixed"])
    assert row["tool_calls"] == {
        "total": 7,
        "by_tool": {"WebSearch": 1, "Bash": 4, "Read": 2},
    }


def test_coarse_activity_falls_back_to_proxies(
    client: TestClient, mixed_signal_run
) -> None:
    """No tool_call/tool_result at all (codex/aider-style) → shell_command/
    file_op/test_execution fold into the mix as proxies."""
    body = _get(client, mixed_signal_run["run_id"])
    row = _row(body, mixed_signal_run["sbs"]["coarse"])
    assert row["tool_calls"] == {
        "total": 7,
        "by_tool": {"shell_command": 4, "file_op": 2, "test_execution": 1},
    }
    # proxy fold doesn't suppress the standalone counters
    assert row["shell_commands"] == 4
    assert row["file_ops"] == 2
    assert row["test_executions"] == 1


def test_empty_workspace_surfaced_on_row(
    client: TestClient, mixed_signal_run
) -> None:
    body = _get(client, mixed_signal_run["run_id"])
    assert _row(body, mixed_signal_run["sbs"]["empty"])["empty_workspace"] is True
    for key in ("hook", "mixed", "coarse"):
        assert _row(body, mixed_signal_run["sbs"][key])["empty_workspace"] is False


# ---------------------------------------------------------------------------
# PR27 — trials: per-cell rollups with mean ± sd variance
# ---------------------------------------------------------------------------


@pytest.fixture()
def trialed_run(session_factory: sessionmaker[Session]):
    """One config × model cell × 3 trials, hand-worked overall scores.

    Scores 6, 8, 9 → mean 23/3 ≈ 7.667; sample sd (n−1) =
    sqrt(14/3 / 2) = sqrt(7/3) ≈ 1.528; n = 3.
    A second cell × 2 trials with one unscored trial exercises the
    missing-score path: n counts only scored trials.
    """
    s = session_factory()
    try:
        run = Run(
            task_prompt="repeat me",
            model_name="qwen3:8b",
            trials=3,
            config={
                "evaluator_model": "qwen3:8b",
                "trials": 3,
            },
            status="done",
        )
        s.add(run)
        s.flush()
        cell_a = {"adapter": "miniloop", "name": "cfg-a"}
        cell_b = {"adapter": "codex", "name": "cfg-b"}
        sbs: dict[str, list[Sandbox]] = {"a": [], "b": []}
        for i in (1, 2, 3):
            sbs["a"].append(
                Sandbox(
                    run_id=run.id,
                    name=f"cfg-a · t{i}",
                    harness_config={**cell_a, "trial_index": i},
                    status="done",
                    terminal_reason="agent_done",
                )
            )
        for i in (1, 2):
            sbs["b"].append(
                Sandbox(
                    run_id=run.id,
                    name=f"cfg-b · t{i}",
                    harness_config={**cell_b, "trial_index": i},
                    status="done",
                    terminal_reason="agent_done",
                )
            )
        s.add_all([sb for group in sbs.values() for sb in group])
        s.flush()
        # cell A: all three scored — 6, 8, 9 (in insertion order)
        for sb, sc in zip(sbs["a"], (6.0, 8.0, 9.0), strict=True):
            s.add(Score(sandbox_id=sb.id, dimension="overall", score=sc))
        # cell B: only trial 1 scored (trial 2 failed unscored)
        s.add(Score(sandbox_id=sbs["b"][0].id, dimension="overall", score=5.0))
        s.commit()
        return {"run_id": run.id, "a": [sb.id for sb in sbs["a"]],
                "b": [sb.id for sb in sbs["b"]]}
    finally:
        s.close()


def _cell(body: dict, label: str) -> dict:
    return next(c for c in body["cells"] if c["label"] == label)


def test_trial_cell_rollup_hand_worked(client: TestClient, trialed_run) -> None:
    """Hand-worked mean ± sd: scores 6/8/9 → mean 7.667, sample sd 1.528, n=3."""
    body = _get(client, trialed_run["run_id"])
    cell = _cell(body, "miniloop")  # label = adapter · packs shape
    assert cell["sandbox_count"] == 3
    assert cell["overall_mean"] == 7.667
    assert cell["overall_sd"] == 1.528
    assert cell["overall_n"] == 3


def test_trial_cell_rollup_counts_scored_trials_only(
    client: TestClient, trialed_run
) -> None:
    """A trial with no overall score is excluded from n — sd needs ≥2."""
    body = _get(client, trialed_run["run_id"])
    cell = _cell(body, "codex")
    assert cell["sandbox_count"] == 2
    assert cell["overall_mean"] == 5.0
    assert cell["overall_sd"] is None  # <2 scored trials
    assert cell["overall_n"] == 1


def test_trial_sandbox_rows_carry_cell_and_index(
    client: TestClient, trialed_run
) -> None:
    """Per-sandbox analytics rows self-describe their cell + trial_index so
    the UI can group trials under one header."""
    body = _get(client, trialed_run["run_id"])
    rows = {str(r["sandbox_id"]): r for r in body["sandboxes"]}
    a_rows = [rows[str(sid)] for sid in trialed_run["a"]]
    assert sorted(r["trial_index"] for r in a_rows) == [1, 2, 3]
    assert len({r["cell"] for r in a_rows}) == 1  # one shared cell key
    b_rows = [rows[str(sid)] for sid in trialed_run["b"]]
    assert a_rows[0]["cell"] != b_rows[0]["cell"]


def test_wall_clock_is_the_sandbox_span_not_the_wait_for_siblings(
    client: TestClient, session_factory, analytics_run
) -> None:
    """A cell that ran 2 minutes reports 2 minutes, even when its last
    pre-judge event landed 9 minutes in (it waited on a slower sibling)."""
    from datetime import UTC, datetime, timedelta

    from db.models import Sandbox

    start = datetime(2026, 1, 1, tzinfo=UTC)
    with session_factory() as s:
        sb = s.get(Sandbox, analytics_run["sb1"])
        sb.started_at = start
        sb.finished_at = start + timedelta(seconds=120)
        s.commit()
    body = _get(client, analytics_run["run_id"])
    sb1 = next(
        x for x in body["sandboxes"] if x["sandbox_id"] == str(analytics_run["sb1"])
    )
    assert sb1["wall_clock_seconds"] == pytest.approx(120.0)
