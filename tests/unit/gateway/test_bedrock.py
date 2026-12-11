import json
import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager
from threading import Event
from unittest.mock import MagicMock, Mock

import anyio
import pytest
from botocore.exceptions import EndpointConnectionError
from botocore.stub import Stubber
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from api.deps import get_db
from api.main import app as api_app
from api.routers.models import _service_cred
from db.models import Base, BedrockConnection
from db.session import make_engine, make_session_factory
from gateway import bedrock_connection, deps, main, metering
from gateway.bedrock_connection import Credentials, encryption_key, save_credentials
from gateway.creds import mint_cred
from gateway.main import app as gateway_app

PARAMS = {
    "region": "us-east-1",
    "access_key_id": "fake-access-id",
    "secret_access_key": "fake-access-secret",
    "session_token": "fake-session-token",
}
MODEL = "amazon.nova-lite-v1:0"
CHAT = {
    "model": f"bedrock/{MODEL}",
    "messages": [{"role": "user", "content": "Hello"}],
}
AWS_ARGS = {"modelId": MODEL, "messages": [{"role": "user", "content": [{"text": "Hello"}]}]}
AWS_USAGE = {"inputTokens": 8, "outputTokens": 2, "totalTokens": 10}
USAGE = {"prompt_tokens": 8, "completion_tokens": 2, "total_tokens": 10}
DEV = {"Authorization": "Bearer heg-dev"}


@pytest.fixture
def workspace(tmp_path, monkeypatch):
    monkeypatch.setenv("BEDROCK_ENCRYPTION_KEY", Fernet.generate_key().decode())
    engine = make_engine(f"sqlite:///{tmp_path / 'bedrock.db'}")
    Base.metadata.create_all(engine)
    sessions = make_session_factory(engine)

    def db() -> Iterator:
        with sessions() as session:
            yield session

    monkeypatch.setitem(api_app.dependency_overrides, get_db, db)
    monkeypatch.setattr(deps, "get_session_factory", lambda: sessions)
    yield sessions
    engine.dispose()


def _foundation(model_id=MODEL, inference="ON_DEMAND"):
    return {
        "modelArn": f"arn:aws:bedrock:us-east-1::foundation-model/{model_id}",
        "modelId": model_id,
        "modelName": model_id,
        "providerName": "Amazon",
        "inferenceTypesSupported": [inference],
    }


def test_workspace_discovery_and_connection_lifecycle(workspace, monkeypatch):
    aws = Credentials.model_validate(PARAMS).client("bedrock")
    stub = Stubber(aws)
    denied = "amazon.nova-pro-v1:0"
    profile = "us.amazon.nova-lite-v1:0"

    def expect_discovery():
        stub.add_response(
            "list_foundation_models",
            {
                "modelSummaries": [
                    _foundation(),
                    _foundation(denied),
                    _foundation("other", "PROVISIONED"),
                ]
            },
            {"byOutputModality": "TEXT"},
        )
        for model, authorization in [(MODEL, "AUTHORIZED"), (denied, "NOT_AUTHORIZED")]:
            stub.add_response(
                "get_foundation_model_availability",
                {
                    "modelId": model,
                    "authorizationStatus": authorization,
                    "agreementAvailability": {"status": "AVAILABLE"},
                    "entitlementAvailability": "AVAILABLE",
                    "regionAvailability": "AVAILABLE",
                },
                {"modelId": model},
            )
        arn = f"arn:aws:bedrock:us-east-1:123456789012:inference-profile/{profile}"
        stub.add_response(
            "list_inference_profiles",
            {
                "inferenceProfileSummaries": [],
                "nextToken": "next-page",
            },
            {},
        )
        stub.add_response(
            "list_inference_profiles",
            {
                "inferenceProfileSummaries": [
                    {
                        "inferenceProfileId": profile,
                        "inferenceProfileName": "Nova Lite US",
                        "inferenceProfileArn": arn,
                        "models": [{"modelArn": _foundation()["modelArn"]}],
                        "status": "ACTIVE",
                        "type": "SYSTEM_DEFINED",
                    }
                ]
            },
            {"nextToken": "next-page"},
        )

    def client(self, service, **kwargs):
        assert service == "bedrock"
        assert self.session_token.get_secret_value() == PARAMS["session_token"]
        return aws

    monkeypatch.setattr(Credentials, "client", client)
    api = TestClient(api_app)
    gateway = TestClient(gateway_app)
    assert api.get("/api/bedrock").json() == {"enabled": True, "region": None}
    with stub:
        for method, path in [("POST", "/api/bedrock/test"), ("PUT", "/api/bedrock")]:
            expect_discovery()
            response = api.request(method, path, json=PARAMS)
            assert response.status_code == 200, response.text
            assert [m["id"] for m in response.json()] == [f"bedrock/{MODEL}", f"bedrock/{profile}"]
            with workspace() as db:
                row = db.get(BedrockConnection, 1)
                if method == "POST":
                    assert row is None
                else:
                    assert row is not None
                    assert all(secret not in row.ciphertext for secret in PARAMS.values())
        status = api.get("/api/bedrock")
        assert status.json() == {"enabled": True, "region": "us-east-1"}
        headers = {
            "Authorization": f"Bearer {_service_cred(deps.get_settings().GATEWAY_CRED_SECRET)}",
            "x-heg-provider": "bedrock",
        }
        expect_discovery()
        catalog = gateway.get("/v1/models", headers=headers)
        assert catalog.headers["x-heg-provider"] == "bedrock"
        assert [m["id"] for m in catalog.json()["data"]] == [
            f"bedrock/{MODEL}",
            f"bedrock/{profile}",
        ]
        stub.assert_no_pending_responses()
    assert api.delete("/api/bedrock").status_code == 204
    assert gateway.get("/v1/models", headers=headers).status_code == 503


def test_disabled_and_failed_saves_never_store_or_echo_secrets(workspace, monkeypatch):
    api = TestClient(api_app)
    assert api.put("/api/bedrock", json={**PARAMS, "region": "invalid"}).json() == {
        "detail": "Enter a valid AWS region and AWS credentials.",
    }
    aws = Credentials.model_validate(PARAMS).client("bedrock")
    monkeypatch.setattr(Credentials, "client", lambda *args: aws)
    with Stubber(aws) as stub:
        stub.add_client_error(
            "list_foundation_models",
            service_error_code="AccessDeniedException",
            service_message=PARAMS["secret_access_key"],
        )
        response = api.put("/api/bedrock", json=PARAMS)
    assert response.status_code == 403
    assert PARAMS["secret_access_key"] not in response.text
    with workspace() as db:
        assert db.get(BedrockConnection, 1) is None
    monkeypatch.delenv("BEDROCK_ENCRYPTION_KEY")
    assert api.get("/api/bedrock").json() == {"enabled": False, "region": None}
    assert api.put("/api/bedrock", json=PARAMS).status_code == 503


def test_application_profile_uses_arn_for_discovery_and_chat(connected, monkeypatch):
    gateway, _events = connected
    profile_arn = "arn:aws:bedrock:us-east-1:123456789012:application-inference-profile/opaqueid"
    control = Mock()
    control.list_foundation_models.return_value = {"modelSummaries": []}
    control.get_paginator.return_value.paginate.return_value = [{"inferenceProfileSummaries": [{
        "status": "ACTIVE", "type": "APPLICATION", "inferenceProfileId": "opaqueid",
        "inferenceProfileArn": profile_arn, "inferenceProfileName": "App profile",
        "models": [{"modelArn": _foundation()["modelArn"]}],
    }]}]
    runtime = Mock()
    runtime.converse.return_value = {
        "output": {"message": {"content": [{"text": "ok"}]}},
        "usage": AWS_USAGE, "stopReason": "end_turn",
    }
    monkeypatch.setattr(Credentials, "client",
                        lambda _self, service, **_kwargs: control if service == "bedrock" else runtime)
    selected = TestClient(api_app).post("/api/bedrock/test", json=PARAMS).json()[0]["id"]
    response = gateway.post("/v1/chat/completions", headers=DEV, json={**CHAT, "model": selected})
    assert response.status_code == 200
    assert runtime.converse.call_args.kwargs["modelId"] == profile_arn


def test_discovery_deadline_is_shared_between_save_and_gateway(connected, monkeypatch):
    gateway, _events = connected
    control = Mock()

    def slow_catalog(**_):
        time.sleep(0.1)
        return {"modelSummaries": []}

    control.list_foundation_models.side_effect = slow_catalog
    control.get_paginator.return_value.paginate.return_value = []
    monkeypatch.setattr(Credentials, "client", lambda *_args, **_kwargs: control)
    monkeypatch.setattr(bedrock_connection, "_DISCOVERY_TIMEOUT_SECONDS", 0.01, raising=False)
    headers = {
        "Authorization": f"Bearer {_service_cred(deps.get_settings().GATEWAY_CRED_SECRET)}",
        "x-heg-provider": "bedrock",
    }
    assert TestClient(api_app).put("/api/bedrock", json=PARAMS).status_code == 504
    assert gateway.get("/v1/models", headers=headers).status_code == 504


def test_timed_out_discovery_does_not_start_another_page(workspace, monkeypatch):
    control = Mock()
    page_started = Event()
    release_page = Event()
    closed = Event()
    next_page = Mock()
    deadline: anyio.CancelScope

    @contextmanager
    def controlled_timeout(_seconds):
        nonlocal deadline
        with anyio.fail_after(5) as deadline:
            yield deadline

    def expire_timeout():
        deadline.deadline = anyio.current_time()

    def pages():
        page_started.set()
        anyio.from_thread.run_sync(expire_timeout)
        assert release_page.wait(timeout=5)
        yield {"inferenceProfileSummaries": []}
        next_page()
        yield {"inferenceProfileSummaries": []}

    control.list_foundation_models.return_value = {"modelSummaries": []}
    control.get_paginator.return_value.paginate.side_effect = pages
    control.close.side_effect = closed.set
    monkeypatch.setattr(Credentials, "client", lambda *_args, **_kwargs: control)
    monkeypatch.setattr(
        bedrock_connection,
        "anyio",
        Mock(wraps=anyio, fail_after=controlled_timeout),
    )
    try:
        response = TestClient(api_app).post("/api/bedrock/test", json=PARAMS)
        assert response.status_code == 504
        assert page_started.is_set()
        assert not closed.is_set()
    finally:
        release_page.set()
    assert closed.wait(timeout=5)
    next_page.assert_not_called()


@pytest.fixture
def connected(workspace, monkeypatch):
    with workspace() as db:
        save_credentials(db, encryption_key(), Credentials.model_validate(PARAMS))
    events = []

    async def emit(claims, *, event_type, payload, **kwargs):
        events.append((event_type, payload))

    monkeypatch.setattr(metering, "emit_event", emit)
    return TestClient(gateway_app), events


def test_buffered_chat_routes_sdk_and_meters_usage(connected, monkeypatch):
    gateway, events = connected
    aws = Credentials.model_validate(PARAMS).client("bedrock-runtime")
    monkeypatch.setattr(Credentials, "client", lambda *args, **kwargs: aws)
    with Stubber(aws) as stub:
        stub.add_response(
            "converse",
            {
                "output": {"message": {"role": "assistant", "content": [{"text": "Hello back!"}]}},
                "usage": AWS_USAGE,
                "stopReason": "end_turn",
                "metrics": {"latencyMs": 10},
            },
            AWS_ARGS,
        )
        response = gateway.post("/v1/chat/completions", headers=DEV, json=CHAT)
        stub.assert_no_pending_responses()
    assert response.status_code == 200, response.text
    assert response.json()["model"] == CHAT["model"]
    assert response.json()["choices"][0]["message"]["content"] == "Hello back!"
    assert events[-1][0] == "llm_response"
    assert events[-1][1]["provider"] == "bedrock"
    assert events[-1][1]["usage"] == USAGE


def test_sdk_debug_logging_does_not_expose_credentials(workspace, monkeypatch, caplog):
    def send(_self, request):
        raise EndpointConnectionError(endpoint_url=request.url)

    monkeypatch.setattr("botocore.httpsession.URLLib3Session.send", send)
    with caplog.at_level(logging.DEBUG, logger="botocore"):
        response = TestClient(api_app).post("/api/bedrock/test", json=PARAMS)
    assert response.status_code == 502
    for name in ("access_key_id", "secret_access_key", "session_token"):
        assert PARAMS[name] not in caplog.text


@pytest.mark.parametrize("stream", [False, True])
def test_bedrock_budgets_the_same_cap_it_sends(connected, monkeypatch, stream):
    gateway, _events = connected
    aws = Mock()
    aws.converse.side_effect = AssertionError("must not invoke AWS over budget")
    aws.converse_stream.side_effect = AssertionError("must not invoke AWS over budget")
    monkeypatch.setattr(Credentials, "client", lambda *args, **kwargs: aws)
    monkeypatch.setattr(
        main,
        "_budget_reads",
        lambda *_: (
            {"added_tokens": 0, "added_cost_usd": 0.0, "extensions": 0, "warned": set()},
            0,
            None,
        ),
    )
    token = mint_cred(run_id="de000000-0000-4000-8000-000000000001",
                      sandbox_id=None, secret=deps.get_settings().GATEWAY_CRED_SECRET,
                      max_tokens=10)
    response = gateway.post(
        "/v1/chat/completions", headers={"Authorization": f"Bearer {token}"},
        json={**CHAT, "stream": stream, "max_tokens": 1, "max_completion_tokens": 11},
    )
    assert response.status_code == 429
    assert not aws.mock_calls


@pytest.mark.parametrize("model_id", [MODEL, "us." + MODEL, "anthropic.claude-test-v1:0"])
def test_model_output_caps(connected, monkeypatch, model_id):
    gateway, _events = connected
    aws = Mock()
    aws.converse.return_value = {
        "output": {"message": {"content": [{"text": "ok"}]}},
        "usage": AWS_USAGE, "stopReason": "end_turn",
    }
    monkeypatch.setattr(Credentials, "client", lambda *args, **kwargs: aws)
    response = gateway.post("/v1/chat/completions", headers=DEV,
                            json={**CHAT, "model": f"bedrock/{model_id}", "max_tokens": 8192})
    assert response.status_code == 200
    expected = 8192 if model_id.startswith("anthropic.") else 5000
    assert aws.converse.call_args.kwargs["inferenceConfig"]["maxTokens"] == expected


def test_unsupported_bedrock_knobs_emit_warning(connected, monkeypatch):
    gateway, events = connected
    aws = Mock()
    aws.converse.return_value = {
        "output": {"message": {"content": [{"text": "ok"}]}},
        "usage": AWS_USAGE, "stopReason": "end_turn",
    }
    monkeypatch.setattr(Credentials, "client", lambda *args, **kwargs: aws)
    for options in ({"seed": 0, "reasoning_effort": "high"}, {"reasoning_effort": "none"}):
        response = gateway.post("/v1/chat/completions", headers=DEV, json={**CHAT, **options})
        assert response.status_code == 200
    warnings = [payload for kind, payload in events if kind == "checkpoint"
                and payload.get("stage") == "unsupported_model_options"]
    assert len(warnings) == 1
    assert set(warnings[0]["options"]) == {"seed", "reasoning_effort"}


def test_streaming_tools_translate_and_meter(connected, monkeypatch):
    gateway, emitted = connected
    events = MagicMock()
    events.__iter__.return_value = iter(
        [
            {"messageStart": {"role": "assistant"}},
            {"contentBlockDelta": {"contentBlockIndex": 0, "delta": {"text": "Looking up"}}},
            {
                "contentBlockStart": {
                    "contentBlockIndex": 1,
                    "start": {
                        "toolUse": {
                            "toolUseId": "tool_id",
                            "name": "lookup",
                        }
                    },
                }
            },
            {
                "contentBlockDelta": {
                    "contentBlockIndex": 1,
                    "delta": {"toolUse": {"input": '{"id":1}'}},
                }
            },
            {"messageStop": {"stopReason": "tool_use"}},
            {"metadata": {"usage": AWS_USAGE}},
        ]
    )
    aws = Mock()
    aws.converse_stream.return_value = {"stream": events}
    monkeypatch.setattr(Credentials, "client", lambda *args, **kwargs: aws)
    body = {
        **CHAT,
        "messages": [
            {"role": "system", "content": "Use tools where helpful"},
            *CHAT["messages"],
            {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": "previous",
                        "type": "function",
                        "function": {"name": "lookup", "arguments": "{}"},
                    },
                ],
            },
            {"role": "tool", "tool_call_id": "previous", "content": "OK"},
        ],
        "tools": [{"type": "function", "function": {"name": "lookup"}}],
        "stream": True,
    }
    response = gateway.post("/v1/chat/completions", headers=DEV, json=body)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")
    frame_text = [line.removeprefix("data: ") for line in response.text.splitlines() if line]
    assert frame_text.pop() == "[DONE]"
    frames = [json.loads(frame) for frame in frame_text]
    assert frames[1]["choices"][0]["delta"] == {"content": "Looking up"}
    assert frames[2]["choices"][0]["delta"]["tool_calls"][0]["index"] == 0
    assert frames[3]["choices"][0]["delta"]["tool_calls"][0]["function"]["arguments"] == '{"id":1}'
    assert frames[4]["choices"][0]["finish_reason"] == "tool_calls"
    assert emitted[-1][0] == "llm_response"
    assert emitted[-1][1]["usage"] == USAGE
    request = aws.converse_stream.call_args.kwargs
    assert request["system"] == [{"text": "Use tools where helpful"}]
    assert request["messages"][1]["content"] == [
        {
            "toolUse": {
                "toolUseId": "previous",
                "name": "lookup",
                "input": {},
            }
        }
    ]
    assert request["messages"][2]["content"] == [
        {
            "toolResult": {
                "toolUseId": "previous",
                "content": [{"text": "OK"}],
            }
        }
    ]
    assert request["toolConfig"]["toolChoice"] == {"auto": {}}
    events.close.assert_called_once()
    aws.close.assert_called_once()
