"""Workspace-level Bedrock connection management."""

from typing import Annotated, Any

import anyio
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from api.deps import get_db
from api.routers.models import ModelInfo
from db.models import BedrockConnection
from gateway.bedrock_connection import (
    BedrockError,
    Credentials,
    encryption_key,
    list_account_models,
    save_credentials,
)

router = APIRouter(prefix="/api/bedrock", tags=["bedrock"])
Database = Annotated[Session, Depends(get_db)]


class ConnectionStatus(BaseModel):
    enabled: bool
    region: str | None = None


def _key() -> Fernet:
    try:
        return encryption_key()
    except BedrockError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


@router.get("", response_model=ConnectionStatus)
async def connection_status(db: Database) -> ConnectionStatus:
    try:
        encryption_key()
    except BedrockError:
        return ConnectionStatus(enabled=False)
    row = db.get(BedrockConnection, 1)
    return ConnectionStatus(enabled=True, region=row.region if row else None)


async def _validate_connection(request: Request) -> tuple[Credentials, list[dict[str, Any]]]:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Bedrock credentials must be submitted as JSON.")
    try:
        credentials = Credentials.model_validate(await request.json())
    except ValueError as exc:
        raise HTTPException(422, "Enter a valid AWS region and AWS credentials.") from exc
    try:
        models = await anyio.to_thread.run_sync(list_account_models, credentials)
    except BedrockError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    return credentials, models


@router.post("/test", response_model=list[ModelInfo])
async def test_connection(request: Request) -> list[dict]:
    _key()
    _, models = await _validate_connection(request)
    return models


@router.put("", response_model=list[ModelInfo])
async def connect(request: Request, db: Database) -> list[dict]:
    key = _key()
    credentials, models = await _validate_connection(request)
    save_credentials(db, key, credentials)
    return models


@router.delete("", status_code=204)
async def disconnect(db: Database) -> Response:
    _key()
    row = db.get(BedrockConnection, 1)
    if row is not None:
        db.delete(row)
        db.commit()
    return Response(status_code=204)
