"""Pure translation from harness-eval events to Flightdeck contracts.

Two targets, both defined by Flightdeck's ``packages/contracts``:

- telemetry spans (``POST /api/v1/telemetry/spans``): ``llm_response`` →
  ``model_call``, agent activity → ``tool_call``, ``context_compacted`` →
  ``compaction``;
- policy actions (``POST /api/v1/runs/:id/actions/preflight``): shell
  commands and file operations become ``ActionKind`` + target pairs so
  Flightdeck's policy bundle can say what it would have allowed.
"""

from __future__ import annotations

import math
import re
import shlex
import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

MAX_SPAN_BATCH = 500
_CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
_SPAN_NAMESPACE = uuid.UUID("6f0c1c1e-5d0b-4d5e-9a57-2f1d8f0f7a11")

_VENDOR_BY_ADAPTER = {"claude_code": "claude_code", "codex": "codex"}
_STOP_REASONS = {
    "stop": "end_turn",
    "end_turn": "end_turn",
    "tool_calls": "tool_use",
    "tool_use": "tool_use",
    "function_call": "tool_use",
    "length": "max_tokens",
    "max_tokens": "max_tokens",
    "stop_sequence": "stop_sequence",
    "content_filter": "content_filter",
}
_FILE_OP_KINDS = {
    "read": "fs.read",
    "list": "fs.read",
    "search": "fs.read",
    "glob": "fs.read",
    "grep": "fs.read",
    "write": "fs.write",
    "edit": "fs.write",
    "create": "fs.write",
    "update": "fs.write",
    "add": "fs.write",
    "delete": "fs.delete",
    "remove": "fs.delete",
}
_INSTALLERS = {
    ("pip", "install"),
    ("pip3", "install"),
    ("uv", "add"),
    ("npm", "install"),
    ("npm", "i"),
    ("npm", "add"),
    ("pnpm", "add"),
    ("pnpm", "install"),
    ("yarn", "add"),
    ("cargo", "add"),
    ("gem", "install"),
    ("go", "get"),
}
_VALUE_FLAGS = {
    "-r",
    "--requirement",
    "-c",
    "--constraint",
    "-e",
    "--editable",
    "-i",
    "--index-url",
    "--extra-index-url",
    "-t",
    "--target",
    "--prefix",
    "--registry",
}
_URL = re.compile(r"https?://[^\s'\"|;&)<>]+")
_SEGMENT_SPLIT = re.compile(r"&&|\|\||[;|\n]")
_WORKSPACE_PREFIXES = ("/workspace/", "/work/", "/home/agent/workspace/")


class EventLike(Protocol):
    id: int
    source: str
    ts: datetime
    type: str
    payload: dict[str, Any]


@dataclass(frozen=True)
class Action:
    """One policy-relevant agent action derived from an event."""

    event_id: int
    kind: str
    target: str
    method: str | None = None
    exit_code: int | None = None
    meta: dict[str, Any] = field(default_factory=dict)

    def body(self) -> dict[str, Any]:
        out: dict[str, Any] = {"kind": self.kind, "target": self.target, "meta": self.meta}
        if self.method:
            out["method"] = self.method
        return out


def participant_events(events: Iterable[EventLike]) -> list[EventLike]:
    """Drop the judge phase: everything from the first evaluator event on.

    Same boundary as ``api/routers/analytics.py::_eval_boundaries``.
    """
    rows = list(events)
    boundary = min(
        (e.ts for e in rows if e.source == "evaluator" and e.ts is not None), default=None
    )
    return [
        e
        for e in rows
        if e.source != "evaluator" and not (boundary and e.ts is not None and e.ts >= boundary)
    ]


def span_id(flightdeck_run_id: str, sandbox_id: uuid.UUID, event_id: int) -> str:
    """Deterministic ``span_<ULID-shaped>`` id, so re-exports deduplicate.

    Flightdeck deduplicates span ids across runs, so the destination run is
    part of the id: the same sandbox can be recorded under a second run.
    """
    value = uuid.uuid5(_SPAN_NAMESPACE, f"{flightdeck_run_id}:{sandbox_id}:{event_id}").int
    chars = []
    for _ in range(26):
        chars.append(_CROCKFORD[value & 31])
        value >>= 5
    return "span_" + "".join(reversed(chars))


def vendor_for_adapter(adapter: str | None) -> str:
    return _VENDOR_BY_ADAPTER.get(adapter or "", "internal")


def _iso(ts: datetime) -> str:
    if ts.tzinfo is None:
        ts = ts.replace(tzinfo=UTC)
    return ts.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _count(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    if not math.isfinite(value):
        return 0
    return max(0, int(value))


def _window(ts: datetime, duration_ms: int) -> dict[str, Any]:
    """Events are stamped on completion, so the span ends at ``ts``."""
    return {
        "startedAt": _iso(ts - timedelta(milliseconds=duration_ms)),
        "endedAt": _iso(ts),
        "durationMs": duration_ms,
    }


def _text(value: Any, limit: int = 2000) -> str:
    return str(value)[:limit]


def _model_call(
    payload: dict[str, Any], vendor: str, cost_usd: Callable[[str, int, int, int], float]
) -> dict[str, Any]:
    usage = payload.get("usage") if isinstance(payload.get("usage"), dict) else {}
    tokens_in = _count(usage.get("prompt_tokens"))
    tokens_out = _count(usage.get("completion_tokens"))
    cached = min(_count(usage.get("cache_read_tokens")), tokens_in)
    model = _text(payload.get("model") or "unknown", 200)
    status = payload.get("http_status")
    failed = isinstance(status, int) and status >= 400
    raw_stop = payload.get("finish_reason") or payload.get("stop_reason")
    span: dict[str, Any] = {
        "kind": "model_call",
        "vendor": vendor,
        "model": model,
        "tokensIn": tokens_in,
        "tokensOut": tokens_out,
        "tokensCached": cached,
        "contextTokens": tokens_in,
        "latencyMs": _count(payload.get("total_ms") or payload.get("latency_ms")),
        "costUsd": max(0.0, cost_usd(model, tokens_in, tokens_out, cached)),
        "stopReason": "error" if failed else _STOP_REASONS.get(str(raw_stop), "other"),
        "retries": 0,
    }
    if payload.get("ttft_ms") is not None:
        span["ttftMs"] = _count(payload.get("ttft_ms"))
    cache_write = usage.get("cache_write_tokens") or usage.get("cache_creation_tokens")
    if cache_write is not None:
        span["cacheWriteTokens"] = _count(cache_write)
    if failed:
        span["error"] = f"HTTP {status}"
    attributes = {"heg.provider": payload.get("provider"), "heg.cached": payload.get("cached")}
    span["attributes"] = {k: v for k, v in attributes.items() if isinstance(v, (str, bool))}
    return span


def _tool_call(event_type: str, payload: dict[str, Any]) -> dict[str, Any]:
    exit_code = payload.get("exit_code")
    status = str(payload.get("status") or "")
    ok = not (
        (isinstance(exit_code, int) and exit_code != 0)
        or payload.get("timed_out") is True
        or payload.get("ok") is False
        or status in {"failed", "error"}
    )
    if event_type == "tool_call":
        name = payload.get("name") or payload.get("tool") or "tool"
    elif event_type == "file_op":
        name = f"file.{payload.get('op') or 'op'}"
    elif event_type == "shell_command":
        name = "shell"
    else:
        name = "test"
    span: dict[str, Any] = {
        "kind": "tool_call",
        "name": _text(name, 200),
        "ok": ok,
        "bytesIn": 0,
        "bytesOut": _count(payload.get("out_bytes") or payload.get("bytes")),
    }
    if not ok:
        span["errorCode"] = f"exit_{exit_code}" if isinstance(exit_code, int) else "failed"
    attributes: dict[str, Any] = {"heg.event_type": event_type}
    for key in ("command", "path"):
        if payload.get(key):
            attributes[f"heg.{key}"] = _text(payload[key])
    span["attributes"] = attributes
    return span


def _compaction(payload: dict[str, Any]) -> dict[str, Any]:
    before = _count(payload.get("tokens_before") or payload.get("pre_tokens"))
    after = min(_count(payload.get("tokens_after") or payload.get("post_tokens")), before)
    return {
        "kind": "compaction",
        "tokensBefore": before,
        "tokensAfter": after,
        "strategy": "summarize",
        "trigger": "manual" if payload.get("trigger") == "manual" else "threshold",
        "droppedItems": [],
        "summary": _text(payload.get("summary") or ""),
    }


def events_to_spans(
    events: Iterable[EventLike],
    *,
    flightdeck_run_id: str,
    sandbox_id: uuid.UUID,
    adapter: str | None,
    cost_usd: Callable[[str, int, int, int], float] = lambda *_: 0.0,
) -> list[dict[str, Any]]:
    """Translate one sandbox's events (in ``seq`` order) to Flightdeck spans."""
    vendor = vendor_for_adapter(adapter)
    spans: list[dict[str, Any]] = []
    turn = 0
    for event in events:
        payload = event.payload if isinstance(event.payload, dict) else {}
        if event.type == "llm_response":
            body = _model_call(payload, vendor, cost_usd)
            duration = body["latencyMs"]
            turn += 1
        elif event.type in {"tool_call", "shell_command", "file_op", "test_execution"}:
            body = _tool_call(event.type, payload)
            duration = _count(payload.get("duration_ms"))
        elif event.type == "context_compacted":
            body = _compaction(payload)
            duration = 0
        else:
            continue
        spans.append(
            {
                "id": span_id(flightdeck_run_id, sandbox_id, event.id),
                "runId": flightdeck_run_id,
                "parentId": None,
                "turnIndex": max(turn - 1, 0),
                **_window(event.ts, duration),
                **body,
            }
        )
    return spans


def _relative(path: str) -> str:
    for prefix in _WORKSPACE_PREFIXES:
        if path.startswith(prefix):
            return path[len(prefix) :]
    return path


def _positional(words: list[str]) -> list[str]:
    """Arguments that are neither flags nor a flag's value."""
    out: list[str] = []
    skip = False
    for word in words:
        if skip:
            skip = False
        elif word in _VALUE_FLAGS:
            skip = True
        elif not word.startswith("-"):
            out.append(word)
    return out


_HEREDOC = re.compile(r"(?<!<)<<(?!<)-?\s*\\?(['\"]?)([^\s'\"<>|;&()\\]+)\1")
_SHELLS = {"sh", "bash", "zsh", "dash"}


def _strip_heredocs(command: str) -> str:
    """Drop heredoc bodies: they are file content, not commands."""
    out: list[str] = []
    pending: list[str] = []
    for line in command.split("\n"):
        if pending:
            if line.strip() == pending[0]:
                pending.pop(0)
            continue
        out.append(line)
        pending = [match.group(2) for match in _HEREDOC.finditer(line)]
    return "\n".join(out)


def _split_unquoted(command: str) -> list[str]:
    """Split on shell separators that are outside quotes."""
    parts: list[str] = []
    quote = ""
    start = i = 0
    while i < len(command):
        char = command[i]
        if quote:
            if char == "\\" and quote == '"':
                i += 1
            elif char == quote:
                quote = ""
        elif char in "'\"":
            quote = char
        elif char == "\\":
            i += 1
        else:
            match = _SEGMENT_SPLIT.match(command, i)
            if match:
                parts.append(command[start:i])
                start = i = match.end()
                continue
        i += 1
    parts.append(command[start:])
    return parts


def _segments(command: str, depth: int = 0) -> list[list[str]]:
    """Simple commands in a shell line, looking inside ``bash -lc '...'``."""
    found: list[list[str]] = []
    for segment in _split_unquoted(_strip_heredocs(command)):
        try:
            words = shlex.split(segment)
        except ValueError:
            words = segment.split()
        head = words[0].rsplit("/", 1)[-1] if words else ""
        script = None
        # Only the shell's own flags, before its first operand, name a script.
        i = 1
        while i < len(words) - 1:
            word = words[i]
            if word in {"-o", "+o", "-O", "+O"}:
                i += 2
                continue
            if not word.startswith(("-", "+")):
                break
            if re.fullmatch(r"-[a-z]*c", word):
                script = words[i + 1]
                break
            i += 1
        if head in _SHELLS and script is not None and depth < 2:
            found.extend(_segments(script, depth + 1))
        elif words:
            found.append(words)
    return found


def _shell_actions(event_id: int, command: str, exit_code: int | None) -> list[Action]:
    """The command itself, plus the installs, egress and pushes inside it."""
    actions = [Action(event_id, "shell.exec", command[:2000], exit_code=exit_code)]
    segments = _segments(command)
    # One exit code covers the whole line: a failure cannot be pinned on any
    # one of several commands, so those are replayed without an outcome.
    if len(segments) > 1 and exit_code != 0:
        exit_code = None
    for words in segments:
        segment = " ".join(words)
        while words and ("=" in words[0] or words[0] in {"sudo", "env"}):
            words = words[1:]
        if not words:
            continue
        head = words[0].rsplit("/", 1)[-1]
        if head in {"python", "python3"} and words[1:3] == ["-m", "pip"]:
            head, words = "pip", words[2:]
        rest = _positional(words[1:])
        if rest and (head, rest[0]) in _INSTALLERS:
            for package in rest[1:]:
                if not re.match(r"^[.~/]", package):
                    name = re.split(r"[=<>!~\[]", package, maxsplit=1)[0] or package
                    actions.append(Action(event_id, "pkg.install", name, exit_code=exit_code))
        elif head in {"curl", "wget"}:
            method = "GET"
            for i, word in enumerate(words):
                if word in {"-X", "--request"} and i + 1 < len(words):
                    method = words[i + 1].upper()
                elif word in {"-d", "--data", "--data-raw", "--data-binary", "-F", "--form"}:
                    method = "POST" if method == "GET" else method
            if method not in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                method = "GET"
            for url in _URL.findall(segment):
                actions.append(
                    Action(event_id, "net.egress", url, method=method, exit_code=exit_code)
                )
        elif head == "git" and rest[:1] == ["push"]:
            forced = any(w in {"-f", "--force", "--force-with-lease"} for w in words)
            kind = "git.force_push" if forced else "git.push"
            target = rest[1] if len(rest) > 1 else "origin"
            actions.append(Action(event_id, kind, target, exit_code=exit_code))
        elif head == "rm" and rest:
            for path in rest:
                actions.append(Action(event_id, "fs.delete", _relative(path), exit_code=exit_code))
    return actions


def events_to_actions(events: Iterable[EventLike]) -> list[Action]:
    """Policy-relevant actions, in first-seen order, each distinct one once."""
    actions: list[Action] = []
    seen: set[tuple[str, str, str | None]] = set()
    for event in events:
        payload = event.payload if isinstance(event.payload, dict) else {}
        found: list[Action] = []
        if event.type == "shell_command" and payload.get("command"):
            code = payload.get("exit_code")
            found = _shell_actions(
                event.id, str(payload["command"]), code if isinstance(code, int) else None
            )
        elif event.type == "file_op":
            kind = _FILE_OP_KINDS.get(str(payload.get("op") or "").lower())
            if kind is None and (payload.get("paths") or payload.get("changes")):
                kind = "fs.write"
            paths = payload.get("paths") or [payload.get("path")]
            for path in paths if kind else []:
                if isinstance(path, str) and path:
                    found.append(Action(event.id, kind, _relative(path)))
        for action in found:
            key = (action.kind, action.target, action.method)
            if key not in seen:
                seen.add(key)
                actions.append(action)
    return actions
