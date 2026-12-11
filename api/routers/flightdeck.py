"""Optional Flightdeck bridge endpoints (``/api/flightdeck/*``).

Disabled unless ``FLIGHTDECK_URL`` is set. An export sends one finished
sandbox's trace to a Flightdeck run and replays its actions through
Flightdeck's policy preflight; the resulting report is stored as an
append-only ``flightdeck_export`` checkpoint event.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.config import get_settings
from api.deps import RunPathId, get_db
from api.flightdeck.client import FlightdeckClient, FlightdeckConfig, FlightdeckError
from api.flightdeck.mapping import (
    MAX_SPAN_BATCH,
    Action,
    events_to_actions,
    events_to_spans,
    participant_events,
)
from api.pricing import PriceBook, estimate_cost_usd, load_book
from db.models import Event, Run, Sandbox
from orchestrator import state_machine
from orchestrator.events import emit
from orchestrator.matrix import sandbox_model

router = APIRouter(prefix="/api/flightdeck", tags=["flightdeck"])
Database = Annotated[Session, Depends(get_db)]

EXPORT_STAGE = "flightdeck_export"
_ID_PATTERN = r"^{prefix}_[0-9A-HJKMNP-TV-Z]{{26}}$"
_MAX_FINDINGS = 100
_MAX_TICKET_ATTEMPTS = 10


def get_flightdeck_config() -> FlightdeckConfig:
    settings = get_settings()
    return FlightdeckConfig(
        url=settings.FLIGHTDECK_URL.strip(),
        web_url=settings.FLIGHTDECK_WEB_URL.strip(),
        agent_token=settings.FLIGHTDECK_AGENT_TOKEN.strip(),
        agent_id=settings.FLIGHTDECK_AGENT_ID.strip(),
        demo=settings.FLIGHTDECK_DEMO,
        max_actions=settings.FLIGHTDECK_MAX_ACTIONS,
    )


def get_flightdeck_transport() -> Any:
    """Test seam: an httpx transport override (``None`` = real network)."""
    return None


Config = Annotated[FlightdeckConfig, Depends(get_flightdeck_config)]
Transport = Annotated[Any, Depends(get_flightdeck_transport)]


class FlightdeckStatus(BaseModel):
    enabled: bool
    mode: str
    url: str | None = None
    web_url: str | None = None
    reachable: bool = False
    detail: str | None = None


class ExportIn(BaseModel):
    flightdeck_run_id: str | None = Field(
        default=None, pattern=_ID_PATTERN.format(prefix="run")
    )
    ticket_id: str | None = Field(default=None, pattern=_ID_PATTERN.format(prefix="tkt"))
    replay_policy: bool = True
    # Record under a fresh Flightdeck run instead of the previous export's.
    new_run: bool = False


class SpanCounts(BaseModel):
    sent: int = 0
    accepted: int = 0
    duplicates: int = 0
    rejected: int = 0


class PolicyFinding(BaseModel):
    kind: str
    target: str
    effect: str
    rule_id: str
    reason: str
    approval_mode: str | None = None


class PolicyReport(BaseModel):
    replayed: int = 0
    allow: int = 0
    deny: int = 0
    require_approval: int = 0
    skipped: int = 0
    compliance_pct: float | None = None
    taint: str | None = None
    findings: list[PolicyFinding] = Field(default_factory=list)


class ExportReport(BaseModel):
    sandbox_id: uuid.UUID
    flightdeck_run_id: str
    flightdeck_agent_id: str | None = None
    run_url: str | None = None
    mode: str
    exported_at: datetime
    spans: SpanCounts
    policy: PolicyReport | None = None
    trace_summary: dict[str, Any] | None = None


class SandboxExport(BaseModel):
    sandbox_id: uuid.UUID
    name: str | None
    adapter: str | None
    model: str
    status: str
    exportable: bool
    report: ExportReport | None = None


class RunExports(BaseModel):
    run_id: uuid.UUID
    sandboxes: list[SandboxExport]


def _require_enabled(config: FlightdeckConfig) -> None:
    if not config.enabled:
        raise HTTPException(409, "Flightdeck is not configured (set FLIGHTDECK_URL).")


def _reports(db: Session, run_id: uuid.UUID) -> dict[uuid.UUID, list[ExportReport]]:
    """Every stored export report per sandbox, oldest first."""
    rows = db.execute(
        select(Event)
        .where(Event.run_id == run_id, Event.type == "checkpoint", Event.sandbox_id.is_not(None))
        .order_by(Event.id)
    ).scalars()
    reports: dict[uuid.UUID, list[ExportReport]] = {}
    for row in rows:
        payload = row.payload or {}
        if payload.get("stage") != EXPORT_STAGE:
            continue
        try:
            report = ExportReport.model_validate(payload.get("report"))
        except ValueError:
            continue
        reports.setdefault(row.sandbox_id, []).append(report)
    return reports


def _latest_reports(db: Session, run_id: uuid.UUID) -> dict[uuid.UUID, ExportReport]:
    return {sandbox_id: found[-1] for sandbox_id, found in _reports(db, run_id).items()}


def _cost_fn(book: PriceBook):
    def cost(model: str, tokens_in: int, tokens_out: int, cached: int) -> float:
        price = book.price_for(book.key_for(model))
        if price is None:
            return 0.0
        return estimate_cost_usd(
            price, input_tokens=tokens_in, output_tokens=tokens_out, cache_read_tokens=cached
        )

    return cost


async def _demo_run(
    client: FlightdeckClient,
    dev: dict[str, str],
    platform: dict[str, str],
    *,
    agent_id: str,
    ticket_id: str | None,
    model: str,
) -> str:
    """Dispatch a Flightdeck run on a ticket no other run holds."""
    tickets = [ticket_id] if ticket_id else await client.agent_ok_tickets(dev)
    for candidate in tickets[:_MAX_TICKET_ATTEMPTS]:
        run = await client.create_run(dev, ticket_id=candidate, agent_id=agent_id, model=model)
        if run.get("state") == "dispatched":
            return run["id"]
        await client.abandon_run(platform, run["id"])
    raise FlightdeckError(
        "No Flightdeck ticket could be dispatched for this export "
        "(tickets are claimed or need approval).",
        status=409,
    )


def _plan_steps(actions: list[Action]) -> list[dict[str, Any]]:
    kinds = sorted({action.kind for action in actions}) or ["fs.read"]
    return [
        {
            "summary": "Replay the actions a harness took in a harness-eval sandbox",
            "paths": ["**"],
            "actionKinds": kinds,
        }
    ]


async def _replay(
    client: FlightdeckClient, flightdeck_run_id: str, actions: list[Action], limit: int
) -> PolicyReport:
    report = PolicyReport(skipped=max(len(actions) - limit, 0))
    for action in actions[:limit]:
        body = action.body()
        verdict = await client.preflight(flightdeck_run_id, body)
        decision = verdict.get("decision") or {}
        effect = str(decision.get("effect") or "deny")
        report.replayed += 1
        if effect == "allow":
            report.allow += 1
            failed = action.exit_code not in (None, 0)
            result: dict[str, Any] = {"status": "error" if failed else "ok"}
            if action.exit_code is not None:
                result["exitCode"] = action.exit_code
            reported = await client.report_action(
                flightdeck_run_id, {**body, "actionId": verdict.get("actionId"), "result": result}
            )
            report.taint = (reported.get("taint") or {}).get("level") or report.taint
            continue
        if effect == "require_approval":
            report.require_approval += 1
        else:
            report.deny += 1
        if len(report.findings) < _MAX_FINDINGS:
            report.findings.append(
                PolicyFinding(
                    kind=action.kind,
                    target=action.target[:500],
                    effect=effect,
                    rule_id=str(decision.get("ruleId") or ""),
                    reason=str(decision.get("reason") or ""),
                    approval_mode=decision.get("approvalMode"),
                )
            )
    if report.replayed:
        report.compliance_pct = round(100 * report.allow / report.replayed, 1)
    return report


@router.get("", response_model=FlightdeckStatus)
async def flightdeck_status(config: Config, transport: Transport) -> FlightdeckStatus:
    if not config.enabled:
        return FlightdeckStatus(enabled=False, mode="disabled")
    status = FlightdeckStatus(
        enabled=True, mode=config.mode, url=config.url, web_url=config.web_url or None
    )
    if config.mode == "token" and not config.agent_token:
        status.detail = "Set FLIGHTDECK_AGENT_TOKEN, or FLIGHTDECK_DEMO=true for a demo server."
    try:
        async with FlightdeckClient(config, transport) as client:
            await client.health()
        status.reachable = True
    except FlightdeckError as exc:
        status.detail = str(exc)
    return status


@router.get("/runs/{run_id}", response_model=RunExports)
def run_exports(run_id: RunPathId, db: Database) -> RunExports:
    run = db.get(Run, run_id)
    if run is None:
        raise HTTPException(404, "run not found")
    reports = _latest_reports(db, run_id)
    sandboxes = db.execute(
        select(Sandbox).where(Sandbox.run_id == run_id).order_by(Sandbox.started_at, Sandbox.id)
    ).scalars()
    return RunExports(
        run_id=run_id,
        sandboxes=[
            SandboxExport(
                sandbox_id=sb.id,
                name=sb.name,
                adapter=(sb.harness_config or {}).get("adapter"),
                model=sandbox_model(sb.harness_config or {}, run.model_name),
                status=sb.status,
                exportable=sb.status in state_machine.SANDBOX_TERMINAL,
                report=reports.get(sb.id),
            )
            for sb in sandboxes
        ],
    )


@router.post("/sandboxes/{sandbox_id}/export", response_model=ExportReport)
async def export_sandbox(
    sandbox_id: uuid.UUID,
    db: Database,
    config: Config,
    transport: Transport,
    body: ExportIn | None = None,
) -> ExportReport:
    _require_enabled(config)
    body = body or ExportIn()
    sandbox = db.get(Sandbox, sandbox_id)
    if sandbox is None:
        raise HTTPException(404, "sandbox not found")
    if sandbox.status not in state_machine.SANDBOX_TERMINAL:
        raise HTTPException(409, "Only finished sandboxes can be sent to Flightdeck.")
    run = db.get(Run, sandbox.run_id)
    harness_config = sandbox.harness_config or {}
    model = sandbox_model(harness_config, run.model_name)
    # The judge's own model and tool calls are not the agent's behaviour.
    events = participant_events(
        db.execute(
            select(Event).where(Event.sandbox_id == sandbox_id).order_by(Event.id)
        ).scalars()
    )
    actions = events_to_actions(events) if body.replay_policy else []
    history = _reports(db, sandbox.run_id).get(sandbox_id, [])
    previous = history[-1] if history else None
    flightdeck_run_id = body.flightdeck_run_id or (
        previous.flightdeck_run_id
        if previous and not body.ticket_id and not body.new_run
        else None
    )
    agent_id = (previous.flightdeck_agent_id if previous else None) or config.agent_id or None
    if config.mode == "token":
        if not config.agent_token:
            raise HTTPException(409, "Flightdeck token mode needs FLIGHTDECK_AGENT_TOKEN.")
        if not flightdeck_run_id:
            raise HTTPException(
                422, "Enter the Flightdeck run id this sandbox should be recorded under."
            )

    try:
        async with FlightdeckClient(config, transport) as client:
            dev: dict[str, str] | None = None
            if config.mode == "demo":
                dev = await client.demo_login(config.demo_dev_persona)
                platform = await client.demo_login(config.demo_platform_persona)
                if not agent_id:
                    agents = await client.list_agents(dev)
                    if not agents:
                        raise FlightdeckError("Flightdeck has no enabled coding agent.", 409)
                    agent_id = agents[0]["id"]
                await client.mint_agent_token(platform, agent_id)
                if not flightdeck_run_id:
                    flightdeck_run_id = await _demo_run(
                        client,
                        dev,
                        platform,
                        agent_id=agent_id,
                        ticket_id=body.ticket_id,
                        model=model,
                    )
            assert flightdeck_run_id is not None

            # Policy already replayed on this destination, on any earlier export.
            replayed = next(
                (
                    r.policy
                    for r in reversed(history)
                    if r.flightdeck_run_id == flightdeck_run_id and r.policy is not None
                ),
                None,
            )
            same_run = any(r.flightdeck_run_id == flightdeck_run_id for r in history)
            if not same_run:
                try:
                    await client.submit_plan(flightdeck_run_id, _plan_steps(actions))
                except FlightdeckError as exc:
                    # A run that already left planning keeps its plan.
                    if exc.upstream_status != 409:
                        raise

            spans = events_to_spans(
                events,
                flightdeck_run_id=flightdeck_run_id,
                sandbox_id=sandbox_id,
                adapter=harness_config.get("adapter"),
                cost_usd=_cost_fn(load_book(db)),
            )
            counts = SpanCounts(sent=len(spans))
            for start in range(0, len(spans), MAX_SPAN_BATCH):
                result = await client.ingest_spans(spans[start : start + MAX_SPAN_BATCH])
                counts.accepted += int(result.get("accepted", 0))
                counts.duplicates += int(result.get("duplicates", 0))
                counts.rejected += len(result.get("rejected", []))
            if spans and counts.accepted + counts.duplicates == 0:
                raise FlightdeckError(
                    f"Flightdeck accepted no telemetry for run {flightdeck_run_id}; "
                    "check that the agent token owns that run.",
                    status=409,
                )

            policy = None
            if replayed is not None:
                # Replaying twice would duplicate actions and approvals there.
                policy = replayed
            elif body.replay_policy:
                policy = await _replay(client, flightdeck_run_id, actions, config.max_actions)
            trace_summary = None
            if dev is not None:
                trace_summary = await client.trace_summary(dev, flightdeck_run_id)
    except FlightdeckError as exc:
        raise HTTPException(exc.status, str(exc)) from exc

    report = ExportReport(
        sandbox_id=sandbox_id,
        flightdeck_run_id=flightdeck_run_id,
        flightdeck_agent_id=agent_id,
        run_url=config.run_link(flightdeck_run_id),
        mode=config.mode,
        exported_at=datetime.now(UTC),
        spans=counts,
        policy=policy,
        trace_summary=trace_summary,
    )
    emit(
        db,
        run_id=sandbox.run_id,
        sandbox_id=sandbox_id,
        event_type="checkpoint",
        payload={"stage": EXPORT_STAGE, "report": report.model_dump(mode="json")},
    )
    db.commit()
    return report
