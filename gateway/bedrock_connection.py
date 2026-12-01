"""Shared workspace connection and Bedrock control-plane client."""

from __future__ import annotations

import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from threading import Event
from typing import Any

import anyio
import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError, ParamValidationError
from cryptography.fernet import Fernet, InvalidToken
from pydantic import BaseModel, Field, SecretStr, ValidationError
from sqlalchemy.orm import Session

from db.models import BedrockConnection

MODEL_PREFIX = "bedrock/"
_DISCOVERY_TIMEOUT_SECONDS = 12


def _keep_sdk_log(record: logging.LogRecord) -> bool:
    return record.levelno > logging.DEBUG


for _logger in ("botocore.auth", "botocore.endpoint", "botocore.parsers"):
    logging.getLogger(_logger).addFilter(_keep_sdk_log)


def is_bedrock_model(model: object) -> bool:
    return isinstance(model, str) and model.startswith(MODEL_PREFIX)


class Credentials(BaseModel):
    region: str = Field(pattern=r"^[a-z]{2}(?:-[a-z0-9]+)+-\d+$", max_length=40)
    access_key_id: SecretStr = Field(min_length=1, max_length=128)
    secret_access_key: SecretStr = Field(min_length=1, max_length=256)
    session_token: SecretStr | None = Field(default=None, min_length=1, max_length=16384)

    def client(self, service: str, *, timeout: float = 10) -> Any:
        return boto3.session.Session().client(
            service,
            region_name=self.region,
            aws_access_key_id=self.access_key_id.get_secret_value(),
            aws_secret_access_key=self.secret_access_key.get_secret_value(),
            aws_session_token=self.session_token.get_secret_value() if self.session_token else None,
            config=Config(
                connect_timeout=min(timeout, 5),
                read_timeout=timeout,
                retries={"total_max_attempts": 1},
                ignore_configured_endpoint_urls=True,
            ),
        )


class BedrockError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def aws_error(exc: BotoCoreError | ClientError) -> BedrockError:
    code = exc.response.get("Error", {}).get("Code") if isinstance(exc, ClientError) else None
    if code in {
        "AccessDeniedException",
        "UnrecognizedClientException",
        "ExpiredTokenException",
        "InvalidSignatureException",
        "InvalidClientTokenId",
        "SignatureDoesNotMatch",
    }:
        return BedrockError(
            403, "AWS denied access. Check the credentials, region, and IAM permissions."
        )
    if code == "ValidationException" or isinstance(exc, ParamValidationError):
        return BedrockError(
            400, "Bedrock rejected the request. Check the model and its supported options."
        )
    if code == "ResourceNotFoundException":
        return BedrockError(404, "The Bedrock resource was not found in the configured region.")
    if code in {"ThrottlingException", "ServiceQuotaExceededException"}:
        return BedrockError(429, "Bedrock throttled the request or the AWS quota was exceeded.")
    if code in {"ServiceUnavailableException", "ModelNotReadyException"}:
        return BedrockError(503, "The Bedrock service or model is not ready.")
    if code == "ModelTimeoutException":
        return BedrockError(504, "The Bedrock model timed out.")
    return BedrockError(502, "The gateway could not complete the Bedrock request.")


def encryption_key() -> Fernet:
    key = os.environ.get("BEDROCK_ENCRYPTION_KEY")
    if not key:
        raise BedrockError(503, "Bedrock is disabled. Set BEDROCK_ENCRYPTION_KEY on the workspace.")
    try:
        return Fernet(key)
    except (ValueError, TypeError) as exc:
        raise BedrockError(503, "BEDROCK_ENCRYPTION_KEY is not a valid Fernet key.") from exc


def save_credentials(db: Session, key: Fernet, credentials: Credentials) -> None:
    payload = json.dumps(
        {
            "region": credentials.region,
            "access_key_id": credentials.access_key_id.get_secret_value(),
            "secret_access_key": credentials.secret_access_key.get_secret_value(),
            "session_token": credentials.session_token.get_secret_value()
            if credentials.session_token
            else None,
        }
    ).encode()
    db.merge(
        BedrockConnection(id=1, region=credentials.region, ciphertext=key.encrypt(payload).decode())
    )
    db.commit()


def read_credentials(row: BedrockConnection, key: Fernet) -> Credentials:
    try:
        return Credentials.model_validate_json(key.decrypt(row.ciphertext.encode()))
    except (InvalidToken, ValidationError) as exc:
        raise BedrockError(
            503, "The saved Bedrock credentials could not be decrypted. Reconnect Bedrock."
        ) from exc


def _model_availability(client: Any, model_id: str) -> bool | None:
    try:
        result = client.get_foundation_model_availability(modelId=model_id)
    except (ClientError, BotoCoreError):
        return None
    return (
        result.get("authorizationStatus") != "NOT_AUTHORIZED"
        and result.get("regionAvailability") != "NOT_AVAILABLE"
        and result.get("entitlementAvailability") != "NOT_AVAILABLE"
        and result.get("agreementAvailability", {}).get("status")
        not in {
            "NOT_AVAILABLE",
            "PENDING",
        }
    )


def list_account_models(credentials: Credentials, cancelled: Event) -> list[dict[str, Any]]:
    def check_cancelled() -> None:
        if cancelled.is_set():
            raise BedrockError(504, "Bedrock model discovery timed out. Try again.")

    def availability_for(client: Any, model_id: str) -> bool | None:
        check_cancelled()
        return _model_availability(client, model_id)

    try:
        with closing(credentials.client("bedrock")) as client:
            check_cancelled()
            summaries = client.list_foundation_models(byOutputModality="TEXT")["modelSummaries"]
            models = {
                item["modelId"]: {
                    "id": MODEL_PREFIX + item["modelId"],
                    "name": item["modelName"],
                    "owned_by": item["providerName"],
                }
                for item in summaries
                if "ON_DEMAND" in item.get("inferenceTypesSupported", ())
            }
            if models:
                first, *remaining = models
                availability = availability_for(client, first)
                if availability is not None:
                    if not availability:
                        del models[first]
                    with ThreadPoolExecutor(max_workers=8) as pool:
                        checks = pool.map(
                            lambda model_id: availability_for(client, model_id), remaining
                        )
                        for model_id, available in zip(remaining, checks):
                            if available is False:
                                del models[model_id]
            try:
                pages = iter(client.get_paginator("list_inference_profiles").paginate())
                while True:
                    check_cancelled()
                    page = next(pages, None)
                    if page is None:
                        break
                    for profile in page.get("inferenceProfileSummaries", []):
                        if profile.get("status") != "ACTIVE":
                            continue
                        model_id = (
                            profile["inferenceProfileArn"]
                            if profile.get("type") == "APPLICATION"
                            else profile["inferenceProfileId"]
                        )
                        models[model_id] = {
                            "id": MODEL_PREFIX + model_id,
                            "name": profile["inferenceProfileName"],
                            "owned_by": "AWS Bedrock",
                        }
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "AccessDeniedException":
                    raise
    except (ClientError, BotoCoreError) as exc:
        raise aws_error(exc) from exc
    return sorted(models.values(), key=lambda model: model["id"])


async def discover_account_models(credentials: Credentials) -> list[dict[str, Any]]:
    cancelled = Event()
    try:
        with anyio.fail_after(_DISCOVERY_TIMEOUT_SECONDS):
            return await anyio.to_thread.run_sync(
                list_account_models, credentials, cancelled, abandon_on_cancel=True
            )
    except TimeoutError as exc:
        raise BedrockError(504, "Bedrock model discovery timed out. Try again.") from exc
    finally:
        cancelled.set()
