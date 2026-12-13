"""Saved run templates — CRUD endpoints (no auth)."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.deps import get_db
from api.main import app
from db.models import Base
from db.session import make_engine, make_session_factory

SPEC = {
    "task_prompt": "build 2048",
    "models": ["qwen2.5-coder:3b", "smollm2:135m"],
    "evaluator_model": "qwen2.5-coder:3b",
    "harness_configs": [
        {"adapter": "miniloop", "skill_packs": ["done"], "name": "plain"},
        {"adapter": "miniloop", "skill_packs": [], "system_prompt_extra": "be terse"},
    ],
    "budgets": {"token_budget": 123456},
    "task_inputs": {"repo_url": "https://github.com/octocat/Hello-World"},
    "trials": 2,
}


@pytest.fixture()
def client(tmp_path: Path):
    engine = make_engine(f"sqlite:///{tmp_path}/t.db")
    Base.metadata.create_all(engine)
    sf = make_session_factory(engine)

    def _db():
        with sf() as s:
            yield s

    app.dependency_overrides[get_db] = _db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)
        engine.dispose()


def test_save_list_get_delete_roundtrip(client: TestClient) -> None:
    assert client.get("/api/run-templates").json() == []
    r = client.post(
        "/api/run-templates",
        json={"name": "  nightly matrix ", "description": "d", "spec": SPEC},
    )
    assert r.status_code == 201, r.text
    saved = r.json()
    assert saved["name"] == "nightly matrix"
    assert saved["spec"]["models"] == SPEC["models"]
    assert saved["spec"]["harness_configs"][1]["system_prompt_extra"] == "be terse"
    assert saved["spec"]["budgets"]["token_budget"] == 123456
    assert saved["spec"]["trials"] == 2

    listed = client.get("/api/run-templates").json()
    assert [t["id"] for t in listed] == [saved["id"]]
    assert client.get(f"/api/run-templates/{saved['id']}").json() == saved

    assert client.delete(f"/api/run-templates/{saved['id']}").status_code == 204
    assert client.get(f"/api/run-templates/{saved['id']}").status_code == 404
    assert client.delete(f"/api/run-templates/{saved['id']}").status_code == 404
    assert client.get("/api/run-templates").json() == []


def test_duplicate_name_conflicts_unless_overwrite(client: TestClient) -> None:
    first = client.post("/api/run-templates", json={"name": "A", "spec": SPEC}).json()
    dup = client.post("/api/run-templates", json={"name": "a", "spec": SPEC})
    assert dup.status_code == 409
    assert dup.json()["detail"]["code"] == "name_conflict"
    assert dup.json()["detail"]["id"] == first["id"]

    changed = {**SPEC, "task_prompt": "build tetris"}
    over = client.post(
        "/api/run-templates", json={"name": "a", "spec": changed, "overwrite": True}
    )
    assert over.status_code == 200
    assert over.json()["id"] == first["id"]
    assert over.json()["spec"]["task_prompt"] == "build tetris"
    assert len(client.get("/api/run-templates").json()) == 1


def test_draft_spec_and_validation(client: TestClient) -> None:
    # A half-filled form is saveable — real validation happens at submit.
    r = client.post("/api/run-templates", json={"name": "draft", "spec": {}})
    assert r.status_code == 201
    assert r.json()["spec"]["task_prompt"] == ""
    assert client.post("/api/run-templates", json={"name": "  ", "spec": {}}).status_code == 422
    assert (
        client.post(
            "/api/run-templates", json={"name": "x", "spec": {"trials": 99}}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/run-templates",
            json={"name": "x", "spec": {"task_inputs": {"repo_url": "file:///etc"}}},
        ).status_code
        == 422
    )
