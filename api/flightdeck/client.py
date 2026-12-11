"""Thin async client for the Flightdeck REST surface the bridge uses."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Self

import httpx

API_PREFIX = "/api/v1"


class FlightdeckError(Exception):
    """A Flightdeck call failed; ``status`` is what our API should answer."""

    def __init__(self, message: str, status: int = 502, upstream_status: int | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.upstream_status = upstream_status


@dataclass(frozen=True)
class FlightdeckConfig:
    url: str
    web_url: str = ""
    agent_token: str = ""
    agent_id: str = ""
    demo: bool = False
    demo_dev_persona: str = "priya_dev"
    demo_platform_persona: str = "lee_platform"
    max_actions: int = 200
    timeout_seconds: float = 15.0

    @property
    def enabled(self) -> bool:
        return bool(self.url)

    @property
    def mode(self) -> str:
        if not self.enabled:
            return "disabled"
        return "demo" if self.demo else "token"

    def run_link(self, flightdeck_run_id: str) -> str | None:
        base = (self.web_url or "").rstrip("/")
        return f"{base}/runs/{flightdeck_run_id}" if base else None


def _message(response: httpx.Response) -> str:
    try:
        error = response.json().get("error")
    except ValueError:
        error = None
    if isinstance(error, dict) and error.get("message"):
        return str(error["message"])
    return f"HTTP {response.status_code}"


class FlightdeckClient:
    """One export's worth of calls; owns its HTTP connections."""

    def __init__(
        self, config: FlightdeckConfig, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self.config = config
        self._agent_token = config.agent_token
        self._http = httpx.AsyncClient(
            base_url=config.url.rstrip("/"),
            timeout=config.timeout_seconds,
            transport=transport,
        )

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *exc: object) -> None:
        await self._http.aclose()

    async def _call(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: dict[str, Any] | None = None,
        cookies: dict[str, str] | None = None,
        agent: bool = False,
    ) -> Any:
        headers = {"authorization": f"Bearer {self._agent_token}"} if agent else {}
        if cookies:
            headers["cookie"] = "; ".join(f"{name}={value}" for name, value in cookies.items())
        try:
            response = await self._http.request(
                method, path, json=json, params=params, headers=headers
            )
        except httpx.HTTPError as exc:
            raise FlightdeckError(f"Flightdeck is unreachable at {self.config.url}.") from exc
        if response.status_code >= 400:
            raise FlightdeckError(
                f"Flightdeck rejected {method} {path}: {_message(response)}",
                status=409 if response.status_code in (403, 404, 409) else 502,
                upstream_status=response.status_code,
            )
        return response.json() if response.content else None

    async def health(self) -> dict[str, Any]:
        return await self._call("GET", "/healthz")

    async def demo_login(self, persona: str) -> dict[str, str]:
        """Sign a demo persona in; returns that session's cookies."""
        try:
            response = await self._http.post(
                f"{API_PREFIX}/auth/demo-login", json={"persona": persona}
            )
        except httpx.HTTPError as exc:
            raise FlightdeckError(f"Flightdeck is unreachable at {self.config.url}.") from exc
        if response.status_code >= 400:
            raise FlightdeckError(
                f"Flightdeck demo login as {persona} failed: {_message(response)}. "
                "Demo mode needs a Flightdeck started with `pnpm demo`."
            )
        cookies = dict(response.cookies)
        self._http.cookies.clear()
        return cookies

    async def list_agents(self, cookies: dict[str, str]) -> list[dict[str, Any]]:
        data = await self._call("GET", f"{API_PREFIX}/org", cookies=cookies)
        return [
            agent
            for agent in data.get("agents", [])
            if agent.get("enabled") and agent.get("kind") == "coding"
        ]

    async def mint_agent_token(self, cookies: dict[str, str], agent_id: str) -> None:
        data = await self._call(
            "POST", f"{API_PREFIX}/agent-tokens", json={"agentId": agent_id}, cookies=cookies
        )
        self._agent_token = data["token"]

    async def agent_ok_tickets(self, cookies: dict[str, str], limit: int = 25) -> list[str]:
        data = await self._call(
            "GET",
            f"{API_PREFIX}/tickets",
            params={"eligibility": "agent_ok", "limit": limit},
            cookies=cookies,
        )
        return [item["ticket"]["id"] for item in data.get("items", [])]

    async def create_run(
        self, cookies: dict[str, str], *, ticket_id: str, agent_id: str, model: str
    ) -> dict[str, Any]:
        data = await self._call(
            "POST",
            f"{API_PREFIX}/runs",
            json={"ticketId": ticket_id, "agentId": agent_id, "model": model},
            cookies=cookies,
        )
        return data["run"]

    async def abandon_run(self, cookies: dict[str, str], flightdeck_run_id: str) -> None:
        await self._call(
            "POST",
            f"{API_PREFIX}/runs/{flightdeck_run_id}/abandon",
            json={"reason": "Not dispatchable for a harness-eval export"},
            cookies=cookies,
        )

    async def submit_plan(self, flightdeck_run_id: str, steps: list[dict[str, Any]]) -> str:
        data = await self._call(
            "POST", f"{API_PREFIX}/runs/{flightdeck_run_id}/plan", json={"steps": steps}, agent=True
        )
        return str(data.get("approval") or "")

    async def preflight(self, flightdeck_run_id: str, body: dict[str, Any]) -> dict[str, Any]:
        return await self._call(
            "POST", f"{API_PREFIX}/runs/{flightdeck_run_id}/actions/preflight", json=body, agent=True
        )

    async def report_action(self, flightdeck_run_id: str, body: dict[str, Any]) -> dict[str, Any]:
        return await self._call(
            "POST", f"{API_PREFIX}/runs/{flightdeck_run_id}/actions", json=body, agent=True
        )

    async def ingest_spans(self, spans: list[dict[str, Any]]) -> dict[str, Any]:
        return await self._call(
            "POST", f"{API_PREFIX}/telemetry/spans", json={"spans": spans}, agent=True
        )

    async def trace_summary(
        self, cookies: dict[str, str], flightdeck_run_id: str
    ) -> dict[str, Any] | None:
        data = await self._call(
            "GET", f"{API_PREFIX}/runs/{flightdeck_run_id}/trace", cookies=cookies
        )
        return data.get("summary")
