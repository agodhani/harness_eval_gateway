"""Process-wide pooled ``httpx.AsyncClient``s for the gateway's hot paths
(upstream forwarding, event ingest)."""

from __future__ import annotations

import asyncio
from http.cookiejar import CookieJar, DefaultCookiePolicy

import httpx

# Building an httpx.AsyncClient loads the CA bundle into a fresh SSL context
# (tens of ms) and a new client starts with no connections, so a per-request
# client paid that plus a TCP/TLS handshake on EVERY proxied call. Clients
# are shared per (event loop, target config) instead; keep-alive connections
# are reused across requests.
_ClientKey = tuple[int, str, tuple[tuple[str, str], ...], float, float | None]
_clients: dict[_ClientKey, tuple[asyncio.AbstractEventLoop, httpx.AsyncClient]] = {}

# No cap on concurrent connections (the per-request clients had none, and a
# long-lived stream must never make another sandbox wait on the pool).
_POOL_LIMITS = httpx.Limits(
    max_connections=None, max_keepalive_connections=32, keepalive_expiry=30.0
)


def _no_cookies() -> CookieJar:
    """A jar that stores nothing — the client is shared by every cred, so an
    upstream ``Set-Cookie`` must not ride along on another caller's request."""
    return CookieJar(policy=DefaultCookiePolicy(allowed_domains=[]))


def shared_client(
    *,
    base_url: str = "",
    headers: dict[str, str] | None = None,
    timeout: float,
    limits: httpx.Limits = _POOL_LIMITS,
) -> httpx.AsyncClient:
    """The process-wide pooled client for this target on the running loop.

    Keyed by loop because a connection pool is bound to the loop that opened
    it, and by config so a settings change yields a matching client.
    """
    loop = asyncio.get_running_loop()
    key: _ClientKey = (
        id(loop),
        base_url,
        tuple(sorted((headers or {}).items())),
        timeout,
        limits.keepalive_expiry,
    )
    entry = _clients.get(key)
    if entry is not None and entry[0] is loop and not entry[1].is_closed:
        return entry[1]
    for stale in [k for k, (lp, c) in _clients.items() if lp.is_closed() or c.is_closed]:
        del _clients[stale]
    client = httpx.AsyncClient(
        base_url=base_url,
        headers=headers,
        timeout=timeout,
        limits=limits,
        cookies=_no_cookies(),
    )
    _clients[key] = (loop, client)
    return client


async def close_shared_clients() -> None:
    """Close the running loop's pooled clients (gateway shutdown)."""
    loop = asyncio.get_running_loop()
    for key in [k for k, (lp, _c) in _clients.items() if lp is loop]:
        await _clients.pop(key)[1].aclose()
