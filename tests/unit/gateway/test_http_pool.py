"""Pooled gateway HTTP clients — reuse, isolation, and shutdown."""

from __future__ import annotations

import asyncio

import httpx
import pytest

from gateway import deps, http_pool, metering


@pytest.fixture(autouse=True)
async def _close_pool():
    yield
    await http_pool.close_shared_clients()


async def test_same_target_reuses_one_client() -> None:
    a = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    b = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    assert a is b


async def test_config_change_yields_a_matching_client() -> None:
    a = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    assert http_pool.shared_client(base_url="http://other.test", timeout=5.0) is not a
    assert http_pool.shared_client(base_url="http://up.test", timeout=9.0) is not a
    keyed = http_pool.shared_client(
        base_url="http://up.test", headers={"Authorization": "Bearer k"}, timeout=5.0
    )
    assert keyed is not a
    assert keyed.headers["authorization"] == "Bearer k"
    assert "authorization" not in a.headers


async def test_upstream_dep_shares_the_client_across_requests() -> None:
    clients = []
    for _ in range(2):
        agen = deps.get_upstream_client("ollama")
        clients.append(await agen.__anext__())
        await agen.aclose()
    assert clients[0] is clients[1]
    assert not clients[0].is_closed


async def test_closed_client_is_replaced() -> None:
    a = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    await a.aclose()
    b = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    assert b is not a and not b.is_closed


def test_clients_are_per_event_loop() -> None:
    async def grab() -> httpx.AsyncClient:
        return http_pool.shared_client(base_url="http://up.test", timeout=5.0)

    first = asyncio.run(grab())
    second = asyncio.run(grab())
    assert first is not second


async def test_close_shared_clients_closes_and_forgets() -> None:
    a = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    await http_pool.close_shared_clients()
    assert a.is_closed
    assert http_pool.shared_client(base_url="http://up.test", timeout=5.0) is not a


async def test_upstream_cookies_never_persist(monkeypatch: pytest.MonkeyPatch) -> None:
    """The client is shared by every cred: one caller's upstream Set-Cookie
    must not be replayed on the next caller's request."""
    seen: list[str | None] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request.headers.get("cookie"))
        return httpx.Response(200, headers={"set-cookie": "sid=tenant-a; Path=/"})

    real = httpx.AsyncClient
    monkeypatch.setattr(
        http_pool.httpx,
        "AsyncClient",
        lambda **kw: real(**kw, transport=httpx.MockTransport(handler)),
    )
    client = http_pool.shared_client(base_url="http://up.test", timeout=5.0)
    await client.get("/a")
    await client.get("/b")
    assert seen == [None, None]
    assert len(client.cookies.jar) == 0


async def test_ingest_posts_reuse_one_connection(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    built: list[httpx.AsyncClient] = []
    real = httpx.AsyncClient

    def spy(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(
            lambda request: httpx.Response(200, json={"accepted": 1})
        )
        client = real(*args, **kwargs)
        built.append(client)
        return client

    monkeypatch.setattr(http_pool.httpx, "AsyncClient", spy)
    for _ in range(3):
        code, body = await metering.post_ingest_events([{"type": "error"}])
        assert (code, body) == (200, {"accepted": 1})
    assert len(built) == 1
