"""Bedrock Converse behind the gateway's normal OpenAI/metering pipeline."""

from __future__ import annotations

import json
import re
import time
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import closing
from typing import Any

import anyio
import httpx
from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy.orm import Session, sessionmaker

from db.models import BedrockConnection
from gateway.bedrock_connection import (
    MODEL_PREFIX,
    BedrockError,
    Credentials,
    aws_error,
    encryption_key,
    list_account_models,
    read_credentials,
)


_NOVA_V1_TEXT = re.compile(r"(?:[a-z]+\.)?amazon\.nova-(micro|lite|pro|premier)-v1:\d+")


def bedrock_max_tokens(body: dict[str, Any]) -> int | None:
    requested = body.get("max_completion_tokens")
    if requested is None:
        requested = body.get("max_tokens")
    if requested is None:
        return None
    if type(requested) is not int or requested < 1:
        raise BedrockError(400, "Bedrock requires a positive integer output token limit.")
    model = body.get("model")
    if isinstance(model, str) and _NOVA_V1_TEXT.fullmatch(model.removeprefix(MODEL_PREFIX)):
        return min(requested, 5000)
    return requested


def _text_blocks(content: Any) -> list[dict[str, str]]:
    if content is None:
        return []
    if isinstance(content, str):
        return [{"text": content}] if content else []
    if not isinstance(content, list):
        raise TypeError
    blocks = []
    for part in content:
        if part["type"] != "text" or not isinstance(part["text"], str):
            raise ValueError
        if part["text"]:
            blocks.append({"text": part["text"]})
    return blocks


def converse_request(body: dict[str, Any]) -> dict[str, Any]:
    model = body.get("model")
    if not isinstance(model, str) or not model.removeprefix(MODEL_PREFIX).strip():
        raise BedrockError(400, "Select a Bedrock model ID.")
    try:
        return _converse_request(model.removeprefix(MODEL_PREFIX), body)
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        raise BedrockError(400, "Invalid or unsupported Bedrock chat messages or options.") from exc


def _converse_request(model: str, body: dict[str, Any]) -> dict[str, Any]:
    messages: list[dict[str, Any]] = []
    system = []
    for message in body["messages"]:
        role = message["role"]
        blocks: list[dict[str, Any]] = _text_blocks(message.get("content"))
        if role in {"system", "developer"}:
            system.extend(blocks)
            continue
        if role == "tool":
            blocks = [
                {
                    "toolResult": {
                        "toolUseId": message["tool_call_id"],
                        "content": blocks or [{"text": "(empty result)"}],
                    }
                }
            ]
            role = "user"
        elif role == "assistant":
            for tool in message.get("tool_calls") or []:
                function = tool["function"]
                arguments = json.loads(function["arguments"])
                if not isinstance(arguments, dict):
                    raise TypeError
                blocks.append(
                    {
                        "toolUse": {
                            "toolUseId": tool["id"],
                            "name": function["name"],
                            "input": arguments,
                        }
                    }
                )
        elif role != "user":
            raise ValueError
        if blocks:
            if messages and messages[-1]["role"] == role:
                messages[-1]["content"].extend(blocks)
            else:
                messages.append({"role": role, "content": blocks})
    if not messages:
        raise ValueError

    out: dict[str, Any] = {"modelId": model, "messages": messages}
    inference = {
        target: body[source]
        for source, target in (
            ("temperature", "temperature"),
            ("top_p", "topP"),
            ("stop", "stopSequences"),
        )
        if body.get(source) is not None
    }
    if (max_tokens := bedrock_max_tokens(body)) is not None:
        inference["maxTokens"] = max_tokens
    if isinstance(inference.get("stopSequences"), str):
        inference["stopSequences"] = [inference["stopSequences"]]
    elif inference.get("stopSequences") == []:
        inference.pop("stopSequences")
    if inference:
        out["inferenceConfig"] = inference

    response_format = body.get("response_format") or {}
    format_type = response_format.get("type", "text")
    if format_type == "json_object":
        system.append({"text": "Return a valid JSON object only, without Markdown fences."})
    elif format_type == "json_schema":
        schema = response_format["json_schema"]
        out["outputConfig"] = {
            "textFormat": {
                "type": "json_schema",
                "structure": {
                    "jsonSchema": {
                        "name": schema["name"],
                        "schema": json.dumps(schema["schema"]),
                    }
                },
            }
        }
    elif format_type != "text":
        raise ValueError
    if system:
        out["system"] = system
    if body.get("n") not in (1, None):
        raise ValueError

    choice = body.get("tool_choice") or "auto"
    if choice == "none" and any(
        "toolUse" in block or "toolResult" in block
        for message in messages
        for block in message["content"]
    ):
        raise ValueError
    if body.get("tools") and choice != "none":
        tools = []
        for tool in body["tools"]:
            if tool["type"] != "function":
                raise ValueError
            function = tool["function"]
            spec = {
                "name": function["name"],
                "inputSchema": {"json": function.get("parameters", {"type": "object"})},
            }
            if function.get("description"):
                spec["description"] = function["description"]
            tools.append({"toolSpec": spec})
        if choice == "auto":
            tool_choice = {"auto": {}}
        elif choice == "required":
            tool_choice = {"any": {}}
        elif isinstance(choice, dict) and choice.get("type") == "function":
            tool_choice = {"tool": {"name": choice["function"]["name"]}}
        else:
            raise ValueError
        out["toolConfig"] = {"tools": tools, "toolChoice": tool_choice}
    return out


def _usage(usage: dict[str, Any]) -> dict[str, Any]:
    cached = usage.get("cacheReadInputTokens", 0)
    written = usage.get("cacheWriteInputTokens", 0)
    prompt = usage.get("inputTokens", 0) + cached + written
    output = usage.get("outputTokens", 0)
    return {
        "prompt_tokens": prompt,
        "completion_tokens": output,
        "total_tokens": prompt + output,
        "prompt_tokens_details": {"cached_tokens": cached},
    }


def _finish(reason: str) -> str:
    return {
        "max_tokens": "length",
        "model_context_window_exceeded": "length",
        "tool_use": "tool_calls",
        "guardrail_intervened": "content_filter",
        "content_filtered": "content_filter",
    }.get(reason, "stop")


def _tool_call(tool: dict[str, Any], arguments: str) -> dict[str, Any]:
    return {
        "id": tool["toolUseId"],
        "type": "function",
        "function": {"name": tool["name"], "arguments": arguments},
    }


def _completion(response: dict[str, Any], identity: dict[str, Any]) -> dict[str, Any]:
    blocks = response["output"]["message"]["content"]
    text = "".join(block.get("text", "") for block in blocks)
    message: dict[str, Any] = {"role": "assistant", "content": text}
    tools = [
        _tool_call(tool, json.dumps(tool["input"]))
        for block in blocks
        if (tool := block.get("toolUse")) is not None
    ]
    if tools:
        message["tool_calls"] = tools
        message["content"] = text or None
    return {
        **identity,
        "object": "chat.completion",
        "choices": [
            {"index": 0, "message": message, "finish_reason": _finish(response["stopReason"])}
        ],
        "usage": _usage(response["usage"]),
    }


def _sse(data: dict[str, Any]) -> bytes:
    return f"data: {json.dumps(data, ensure_ascii=False)}\n\n".encode()


class _ConverseStream(httpx.AsyncByteStream):
    def __init__(self, client: Any, events: Any, identity: dict[str, Any]):
        self.client = client
        self.events = events
        self.identity = {"object": "chat.completion.chunk", **identity}

    def _chunk(self, delta: dict[str, Any], finish: str | None = None) -> bytes:
        return _sse(
            {
                **self.identity,
                "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
            }
        )

    def _frames(self) -> Iterator[bytes]:
        tools: dict[int, int] = {}
        for event in self.events:
            if "messageStart" in event:
                yield self._chunk({"role": "assistant"})
            elif "contentBlockStart" in event:
                start = event["contentBlockStart"]
                if tool := start["start"].get("toolUse"):
                    index = tools[start["contentBlockIndex"]] = len(tools)
                    yield self._chunk({"tool_calls": [{"index": index, **_tool_call(tool, "")}]})
            elif "contentBlockDelta" in event:
                block = event["contentBlockDelta"]
                delta = block["delta"]
                if "text" in delta:
                    yield self._chunk({"content": delta["text"]})
                elif "toolUse" in delta:
                    yield self._chunk(
                        {
                            "tool_calls": [
                                {
                                    "index": tools[block["contentBlockIndex"]],
                                    "function": {"arguments": delta["toolUse"]["input"]},
                                }
                            ]
                        }
                    )
            elif "messageStop" in event:
                yield self._chunk({}, _finish(event["messageStop"]["stopReason"]))
            elif "metadata" in event and "usage" in event["metadata"]:
                yield _sse(
                    {**self.identity, "choices": [], "usage": _usage(event["metadata"]["usage"])}
                )

    async def __aiter__(self) -> AsyncIterator[bytes]:
        frames = self._frames()
        try:
            while (
                frame := await anyio.to_thread.run_sync(next, frames, None, abandon_on_cancel=True)
            ) is not None:
                yield frame
        except (BotoCoreError, ClientError) as exc:
            yield _sse({"error": {"message": str(aws_error(exc))}})
            return
        yield b"data: [DONE]\n\n"

    async def aclose(self) -> None:
        def close() -> None:
            try:
                self.events.close()
            finally:
                self.client.close()

        await anyio.to_thread.run_sync(close)


class BedrockTransport(httpx.AsyncBaseTransport):
    def __init__(self, sessions: sessionmaker[Session], timeout: float):
        self.sessions = sessions
        self.timeout = timeout

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        headers = {"x-heg-provider": "bedrock"}
        try:
            catalog = request.method == "GET" and request.url.path == "/v1/models"
            if not catalog and (request.method, request.url.path) != (
                "POST",
                "/v1/chat/completions",
            ):
                raise BedrockError(404, "Bedrock supports /v1/chat/completions only.")
            key = encryption_key()
            with self.sessions() as db:
                row = db.get(BedrockConnection, 1)
                if row is None:
                    raise BedrockError(503, "Connect AWS Bedrock in workspace settings first.")
                credentials = read_credentials(row, key)
            if catalog:
                models = await anyio.to_thread.run_sync(list_account_models, credentials)
                return httpx.Response(200, headers=headers, json={"object": "list", "data": models})
            body = json.loads(request.content)
            args = converse_request(body)
            identity = {
                "id": f"chatcmpl-{uuid.uuid4().hex}",
                "model": body["model"],
                "created": int(time.time()),
            }
            if body.get("stream"):
                stream = await anyio.to_thread.run_sync(
                    self._open_stream, credentials, args, identity
                )
                return httpx.Response(
                    200, headers={"content-type": "text/event-stream"}, stream=stream
                )
            response = await anyio.to_thread.run_sync(self._invoke, credentials, args)
            return httpx.Response(200, json=_completion(response, identity))
        except (ClientError, BotoCoreError) as exc:
            error = aws_error(exc)
        except BedrockError as exc:
            error = exc
        return httpx.Response(
            error.status, headers=headers, json={"error": {"message": str(error)}}
        )

    def _invoke(self, credentials: Credentials, args: dict[str, Any]) -> dict[str, Any]:
        with closing(credentials.client("bedrock-runtime", timeout=self.timeout)) as client:
            return client.converse(**args)

    def _open_stream(
        self,
        credentials: Credentials,
        args: dict[str, Any],
        identity: dict[str, Any],
    ) -> _ConverseStream:
        client = credentials.client("bedrock-runtime", timeout=self.timeout)
        try:
            events = client.converse_stream(**args)["stream"]
        except BaseException:
            client.close()
            raise
        return _ConverseStream(client, events, identity)
