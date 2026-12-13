"""Kubernetes sandbox runtime against a real cluster.

Marked ``k8s``; skipped unless ``HEG_K8S_TEST_CONTEXT`` names a kubeconfig
context whose cluster can pull ``HEG_K8S_TEST_IMAGE`` (default
``heg-testapp:latest``). Local recipe (kind)::

    kind create cluster --name heg
    docker build -f sandbox/images/testapp.Dockerfile -t heg-testapp:latest \\
        sandbox/images/testapp
    kind load docker-image heg-testapp:latest --name heg
    HEG_K8S_TEST_CONTEXT=kind-heg uv run pytest -m k8s
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import time
import uuid
from pathlib import Path

import pytest

from sandbox.kubernetes import KubernetesRuntime
from sandbox.spec import SandboxSpec

pytestmark = pytest.mark.k8s

CONTEXT = os.environ.get("HEG_K8S_TEST_CONTEXT", "")
IMAGE = os.environ.get("HEG_K8S_TEST_IMAGE", "heg-testapp:latest")
NAMESPACE = "heg-runtime-test"


@pytest.fixture(scope="module")
def cluster() -> str:
    if not CONTEXT or shutil.which("kubectl") is None:
        pytest.skip("set HEG_K8S_TEST_CONTEXT (and install kubectl) to run")
    base = ["kubectl", "--context", CONTEXT]
    probe = subprocess.run(
        [*base, "version"], capture_output=True, timeout=30, check=False
    )
    if probe.returncode:
        pytest.skip(f"cluster for context {CONTEXT!r} unreachable")
    subprocess.run(
        [*base, "create", "namespace", NAMESPACE], capture_output=True, check=False
    )
    return CONTEXT


@pytest.fixture()
def runtime(cluster: str, tmp_path: Path) -> KubernetesRuntime:
    return KubernetesRuntime(
        namespace=NAMESPACE,
        context=cluster,
        image_pull_policy="IfNotPresent",
        artifact_root=tmp_path / "artifacts",
        pod_start_timeout=180,
    )


def _spec(runtime: KubernetesRuntime, tmp_path: Path, **kw) -> SandboxSpec:
    sid = str(uuid.uuid4())
    return SandboxSpec(
        sandbox_id=sid,
        run_id=str(uuid.uuid4()),
        image=IMAGE,
        workspace_host_path=runtime.state_dir / sid / "workspace",
        **kw,
    )


def _wait(runtime: KubernetesRuntime, sid: str, want: str, seconds: float = 60) -> dict:
    deadline = time.monotonic() + seconds
    while True:
        status = runtime.status(sid)
        if status["status"] == want:
            return status
        if time.monotonic() > deadline:
            pytest.fail(f"sandbox never reached {want!r}: {status}")
        time.sleep(0.5)


def test_pod_lifecycle_round_trips_the_workspace(
    runtime: KubernetesRuntime, tmp_path: Path
) -> None:
    seed = tmp_path / "seed"
    (seed / "src").mkdir(parents=True)
    (seed / "src" / "main.py").write_text("print('seeded')\n")
    packs = tmp_path / "packs"
    (packs / "pack-a").mkdir(parents=True)
    (packs / "pack-a" / "SKILL.md").write_text("skill\n")
    spec = _spec(
        runtime,
        tmp_path,
        seed_host_path=seed,
        skillpacks_host_path=packs,
        env={"PROBE": "from-spec"},
        cmd=[
            "sh",
            "-c",
            ("cat src/main.py; echo env=$PROBE; cat /opt/skillpacks/pack-a/SKILL.md;"
            " echo made > out.txt; ln -s /etc/passwd escape; sleep 600"),
        ],
    )
    sid = spec.sandbox_id
    try:
        result = runtime.spawn(spec)
        assert result.seed_sha
        with pytest.raises(RuntimeError, match="already exists"):
            runtime.spawn(spec)
        _wait(runtime, sid, "running")
        deadline = time.monotonic() + 30
        while "skill" not in runtime.logs(sid) and time.monotonic() < deadline:
            time.sleep(0.5)
        logs = runtime.logs(sid)
        assert "print('seeded')" in logs
        assert "env=from-spec" in logs
        assert "skill" in logs
        assert runtime.exec(sid, ["cat", "out.txt"]).stdout.strip() == "made"

        runtime.stop(sid, remove=False, timeout=5)
        status = runtime.status(sid)
        assert status["status"] == "exited" and status["running"] is False

        snap = runtime.snapshot(sid, spec.run_id)
        assert (snap.workspace_dir / "out.txt").read_text().strip() == "made"
        assert (snap.workspace_dir / "src" / "main.py").exists()
        # The agent's absolute symlink is dropped, never recreated here.
        assert not (snap.workspace_dir / "escape").is_symlink()
        assert "env=from-spec" in snap.transcript_path.read_text()
        meta = json.loads(snap.meta_path.read_text())
        assert meta["status"] == "exited" and meta["node"]
    finally:
        runtime.remove(sid)
    _wait(runtime, sid, "missing", 90)


def test_remove_copies_workspace_back_like_a_bind_mount(
    runtime: KubernetesRuntime, tmp_path: Path
) -> None:
    """The evaluator reads scores.json from the staged dir after the judge
    exits — no snapshot in between."""
    spec = _spec(runtime, tmp_path, cmd=["sh", "-c", "echo '{}' > scores.json"])
    sid = spec.sandbox_id
    try:
        runtime.spawn(spec)
        status = _wait(runtime, sid, "exited")
        assert status["exit_code"] == 0
    finally:
        runtime.remove(sid)
    assert (Path(spec.workspace_host_path) / "scores.json").read_text().strip() == "{}"


def test_exit_code_and_run_label_cleanup(
    runtime: KubernetesRuntime, tmp_path: Path
) -> None:
    spec = _spec(runtime, tmp_path, cmd=["sh", "-c", "exit 3"])
    runtime.spawn(spec)
    assert _wait(runtime, spec.sandbox_id, "exited")["exit_code"] == 3
    assert runtime.remove_run_containers(spec.run_id) == 1
    _wait(runtime, spec.sandbox_id, "missing", 90)


def test_respawn_under_the_same_id_waits_for_the_old_pod(
    runtime: KubernetesRuntime, tmp_path: Path
) -> None:
    """Judge retries reuse the sandbox id: remove() doesn't wait, so spawn
    must outlast the old pod's termination. Also: ``$(VAR)`` stays literal."""
    spec = _spec(runtime, tmp_path, cmd=["sh", "-c", "echo 'lit=$(WORKSPACE) $$(WORKSPACE) $x'; sleep 600"])
    sid = spec.sandbox_id
    try:
        runtime.spawn(spec)
        _wait(runtime, sid, "running")
        deadline = time.monotonic() + 30
        while "lit=$(WORKSPACE) $$(WORKSPACE) $x" not in runtime.logs(sid):
            assert time.monotonic() < deadline, runtime.logs(sid)
            time.sleep(0.5)
        runtime.remove(sid)
        runtime.spawn(spec)
        _wait(runtime, sid, "running")
    finally:
        runtime.remove(sid)
