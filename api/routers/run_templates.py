"""Saved run templates (``/api/run-templates*``).

A template is a named submit-form spec — the same shape the resubmit
handoff carries — so a comparison that gets re-run often (same harness
matrix, models, judges, budgets) is one click instead of a re-typed form.
No auth: like presets, templates are shared by everyone who can reach the
API.

- ``GET /api/run-templates`` — all templates, most recently updated first.
- ``GET /api/run-templates/{id}`` — one template.
- ``POST /api/run-templates`` — save; a taken name 409s unless
  ``overwrite`` is set, which replaces that template's spec in place.
- ``DELETE /api/run-templates/{id}``.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from api.deps import get_db
from api.schemas import RunTemplateIn, RunTemplateOut
from db.models import RunTemplate

router = APIRouter(prefix="/api/run-templates", tags=["run-templates"])

DbSession = Annotated[Session, Depends(get_db)]


def _by_name(session: Session, name: str) -> RunTemplate | None:
    return session.execute(
        select(RunTemplate).where(func.lower(RunTemplate.name) == name.lower())
    ).scalar_one_or_none()


def _get_or_404(session: Session, template_id: UUID) -> RunTemplate:
    row = session.get(RunTemplate, template_id)
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="run template not found"
        )
    return row


@router.get("")
def list_run_templates(session: DbSession) -> list[RunTemplateOut]:
    rows = session.execute(
        select(RunTemplate).order_by(
            RunTemplate.updated_at.desc(), RunTemplate.name.asc()
        )
    ).scalars()
    return [RunTemplateOut.model_validate(r) for r in rows]


@router.get("/{template_id}")
def get_run_template(template_id: UUID, session: DbSession) -> RunTemplateOut:
    return RunTemplateOut.model_validate(_get_or_404(session, template_id))


@router.post("")
def save_run_template(
    body: RunTemplateIn, session: DbSession, response: Response
) -> RunTemplateOut:
    spec = body.spec.model_dump(mode="json", exclude_none=True)
    existing = _by_name(session, body.name)
    if existing is not None:
        if not body.overwrite:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "name_conflict",
                    "message": f"a run template named {existing.name!r} already exists",
                    "id": str(existing.id),
                },
            )
        existing.name = body.name
        existing.description = body.description
        existing.spec = spec
        existing.updated_at = func.now()
        row = existing
        response.status_code = status.HTTP_200_OK
    else:
        row = RunTemplate(name=body.name, description=body.description, spec=spec)
        session.add(row)
        response.status_code = status.HTTP_201_CREATED
    try:
        session.commit()
    except IntegrityError as exc:
        # Lost a race with another save of the same name.
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "name_conflict",
                "message": f"a run template named {body.name!r} already exists",
            },
        ) from exc
    session.refresh(row)
    return RunTemplateOut.model_validate(row)


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_run_template(template_id: UUID, session: DbSession) -> Response:
    session.delete(_get_or_404(session, template_id))
    session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
