"""KubernetesRuntime — hermetic (no cluster): manifest shape, status
mapping, backend selection, and the workspace-copy safety filter. The real
pod lifecycle is covered by tests/integration/test_kubernetes_runtime.py."""

from __future__ import annotations

import io
import tarfile
from pathlib import Path
from types import SimpleNamespace

import pytest

from sandbox.kubernetes import (
    AGENT,
    KEEPER,
    SEED,
    KubernetesRuntime,
    _skip_unsafe,
    build_runtime,
    qualify_image,
)
from sandbox.runtime import SandboxRuntime
from sandbox.spec import SandboxSpec

SID = "0b0e6a4e-5a0c-4d6e-9d1b-1f2a3b4c5d6e"
RID = "7c1d2e3f-0a1b-4c2d-8e3f-4a5b6c7d8e9f"


def _runtime(tmp_path: Path, **kw) -> KubernetesRuntime:
    return KubernetesRuntime(artifact_root=tmp_path / "artifacts", **kw)


def _spec(tmp_path: Path, **kw) -> SandboxSpec:
    return SandboxSpec(
        sandbox_id=SID, run_id=RID, workspace_host_path=tmp_path / "ws", **kw
    )


@pytest.mark.parametrize(
    "image, registry, expected",
    [
        ("heg-sandbox:latest", "", "heg-sandbox:latest"),
        ("heg-sandbox:latest", "1.dkr.ecr.us-east-1.amazonaws.com/heg/",
         "1.dkr.ecr.us-east-1.amazonaws.com/heg/heg-sandbox:latest"),
        ("team/heg-sandbox:1", "reg.example", "reg.example/team/heg-sandbox:1"),
        ("ghcr.io/x/y:1", "reg.example", "ghcr.io/x/y:1"),
        ("localhost:5000/y:1", "reg.example", "localhost:5000/y:1"),
    ],
)
def test_qualify_image(image: str, registry: str, expected: str) -> None:
    assert qualify_image(image, registry) == expected


def test_pod_manifest(tmp_path: Path) -> None:
    rt = _runtime(
        tmp_path,
        namespace="ns1",
        image_registry="reg.example/heg",
        image_pull_secret="pull",
        node_selector={"workload": "sandboxes"},
        tolerations=[{"key": "sandboxes", "operator": "Exists"}],
        resources={"requests": {"cpu": "1"}, "limits": {}},
    )
    pod = rt.pod_manifest(
        _spec(tmp_path, env={"GATEWAY_CRED": "tok"}, cmd=["python", "-m", "miniloop"])
    )
    assert pod["metadata"]["name"] == f"heg-{SID}"
    assert pod["metadata"]["namespace"] == "ns1"
    assert pod["metadata"]["labels"]["heg.run_id"] == RID
    spec = pod["spec"]
    assert spec["restartPolicy"] == "Never"
    assert spec["automountServiceAccountToken"] is False
    assert spec["shareProcessNamespace"] is True
    assert spec["nodeSelector"] == {"workload": "sandboxes"}
    assert spec["tolerations"] == [{"key": "sandboxes", "operator": "Exists"}]
    assert spec["imagePullSecrets"] == [{"name": "pull"}]
    assert [c["name"] for c in spec["initContainers"]] == [SEED]
    agent, keeper = spec["containers"]
    assert (agent["name"], keeper["name"]) == (AGENT, KEEPER)
    assert agent["image"] == "reg.example/heg/heg-sandbox:latest"
    # cmd overrides CMD only (docker-run semantics): args, not command.
    assert agent["args"] == ["python", "-m", "miniloop"] and "command" not in agent
    env = {e["name"]: e["value"] for e in agent["env"]}
    assert env["GATEWAY_CRED"] == "tok"
    assert env["GATEWAY_BASE_URL"] == "http://gateway:8080"
    assert env["HEG_ROLE"] == "agent"
    assert agent["resources"] == {"requests": {"cpu": "1"}}
    packs = next(m for m in agent["volumeMounts"] if m["name"] == "skillpacks")
    assert packs["readOnly"] is True
    for c in (*spec["initContainers"], *spec["containers"]):
        assert c["securityContext"]["allowPrivilegeEscalation"] is False
    # The keeper never sees the agent's credentials.
    assert "env" not in keeper


def test_pod_name_validation(tmp_path: Path) -> None:
    assert KubernetesRuntime.container_name("eval-" + SID) == f"heg-eval-{SID}"
    with pytest.raises(ValueError, match="invalid pod name"):
        KubernetesRuntime.container_name("bad_id!")


def _pod(agent_state: dict | None, phase: str = "Running") -> dict:
    statuses = [{"name": KEEPER, "state": {"running": {}}}]
    if agent_state is not None:
        statuses.append({"name": AGENT, "state": agent_state})
    return {"status": {"phase": phase, "containerStatuses": statuses}}


@pytest.mark.parametrize(
    "pod, status, exit_code, running",
    [
        (None, "missing", None, False),
        (_pod({"running": {}}), "running", None, True),
        (_pod({"terminated": {"exitCode": 2}}), "exited", 2, False),
        (_pod({"waiting": {"reason": "PodInitializing"}}, "Pending"), "created", None, False),
        (_pod(None, "Pending"), "created", None, False),
        (_pod(None, "Failed"), "dead", None, False),
    ],
)
def test_status_mapping(tmp_path: Path, monkeypatch, pod, status, exit_code, running) -> None:
    rt = _runtime(tmp_path)
    monkeypatch.setattr(rt, "_pod", lambda name: pod)
    got = rt.status(SID)
    assert (got["status"], got["exit_code"], got["running"]) == (status, exit_code, running)


def test_kubectl_argv_and_errors(tmp_path: Path, monkeypatch) -> None:
    seen: list[list[str]] = []

    def fake_run(argv, **kwargs):
        seen.append(argv)
        return SimpleNamespace(returncode=1, stdout="", stderr="boom")

    monkeypatch.setattr("sandbox.kubernetes.subprocess.run", fake_run)
    rt = _runtime(tmp_path, namespace="ns1", context="ctx", kubectl="/bin/k")
    with pytest.raises(RuntimeError, match="boom"):
        rt._kubectl(["get", "pods"])
    assert seen[0] == ["/bin/k", "--context", "ctx", "-n", "ns1", "get", "pods"]
    assert rt.logs(SID) == ""
    assert rt.remove_run_containers("not a label!") == 0


def test_copy_filter_drops_escaping_members(tmp_path: Path) -> None:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        ok = tarfile.TarInfo("ok.txt")
        ok.size = 2
        tar.addfile(ok, io.BytesIO(b"hi"))
        link = tarfile.TarInfo("abs-link")
        link.type = tarfile.SYMTYPE
        link.linkname = "/etc/passwd"
        tar.addfile(link)
        evil = tarfile.TarInfo("../outside.txt")
        evil.size = 1
        tar.addfile(evil, io.BytesIO(b"x"))
    buf.seek(0)
    dest = tmp_path / "dest"
    dest.mkdir()
    with tarfile.open(fileobj=buf) as tar:
        tar.extractall(dest, filter=_skip_unsafe)  # noqa: S202 - data filter
    assert sorted(p.name for p in dest.iterdir()) == ["ok.txt"]
    assert not (tmp_path / "outside.txt").exists()


def _settings(tmp_path: Path, **kw) -> SimpleNamespace:
    return SimpleNamespace(ARTIFACT_ROOT=tmp_path / "artifacts", HOST_DATA_ROOT="", **kw)


def test_build_runtime_defaults_to_docker(tmp_path: Path) -> None:
    rt = build_runtime(_settings(tmp_path))
    assert type(rt) is SandboxRuntime


def test_build_runtime_kubernetes(tmp_path: Path) -> None:
    rt = build_runtime(
        _settings(
            tmp_path,
            SANDBOX_BACKEND="Kubernetes",
            K8S_NAMESPACE="ns2",
            K8S_NODE_SELECTOR='{"a": "b"}',
            K8S_TOLERATIONS="",
            K8S_CPU_REQUEST="500m",
            K8S_MEMORY_LIMIT="4Gi",
        )
    )
    assert isinstance(rt, KubernetesRuntime)
    assert rt.namespace == "ns2"
    assert rt.node_selector == {"a": "b"}
    assert rt.resources == {"requests": {"cpu": "500m"}, "limits": {"memory": "4Gi"}}


@pytest.mark.parametrize(
    "kw, match",
    [
        ({"SANDBOX_BACKEND": "nomad"}, "expected 'docker' or 'kubernetes'"),
        ({"SANDBOX_BACKEND": "kubernetes", "K8S_NODE_SELECTOR": "{nope"}, "not valid JSON"),
        ({"SANDBOX_BACKEND": "kubernetes", "K8S_TOLERATIONS": "{}"}, "JSON list"),
    ],
)
def test_build_runtime_rejects_bad_config(tmp_path: Path, kw, match) -> None:
    with pytest.raises(ValueError, match=match):
        build_runtime(_settings(tmp_path, **kw))


def test_pod_manifest_keeps_dollar_paren_literal(tmp_path: Path) -> None:
    pod = _runtime(tmp_path).pod_manifest(
        _spec(
            tmp_path,
            env={"TASK": "echo $(WORKSPACE)"},
            cmd=["run", "ls $(WORKSPACE)", "make $$(WORKSPACE) $HOME"],
        )
    )
    agent = pod["spec"]["containers"][0]
    assert agent["args"] == ["run", "ls $$(WORKSPACE)", "make $$$$(WORKSPACE) $$HOME"]
    assert {"name": "TASK", "value": "echo $$(WORKSPACE)"} in agent["env"]


def test_keeps_host_data_root_for_local_docker_mounts(tmp_path: Path) -> None:
    rt = _runtime(tmp_path, host_data_root="/srv/heg/data")
    assert rt.to_host_path(tmp_path / "artifacts" / "r" / "s") == Path(
        "/srv/heg/data/artifacts/r/s"
    )
