"""Kubernetes sandbox runtime — one pod per sandbox, on any node.

``SANDBOX_BACKEND=kubernetes`` swaps the Docker runtime for this one: the
orchestrator keeps calling the same ``spawn / status / logs / stop /
snapshot / remove`` surface, but each sandbox is a pod the cluster schedules
onto whichever node has room — so a cluster autoscaler (EKS, GKE, ...) adds
hosts as the matrix grows instead of one Docker daemon capping the run.

No shared filesystem is assumed. The control plane keeps its data tree
(``data/sandboxes``, ``data/artifacts``) exactly as with Docker and the
workspace travels over the Kubernetes API::

    spawn     pod = init container ``seed`` + containers ``agent`` / ``keeper``,
              all on the sandbox image, sharing emptyDir volumes. ``seed``
              blocks until the runtime has streamed the staged workspace and
              skill packs in (``kubectl exec -i ... tar -x``), then the agent
              starts with the image's own entrypoint.
    status    the ``agent`` container's state, in docker's vocabulary
              (``created`` / ``running`` / ``exited`` / ``missing``).
    stop      ``keeper`` signals the agent's processes (shared PID namespace).
    snapshot  ``keeper`` outlives the agent, so /workspace is still readable:
              ``kubectl exec keeper -- tar -c`` → the artifact dir.
    remove    copies /workspace back to the staged dir first when no snapshot
              was taken (the evaluator reads ``scores.json`` from it — the
              bind-mount behaviour, emulated), then deletes the pod.

Model traffic: pods reach the gateway at ``http://gateway:8080`` — a
``gateway`` Service in the sandbox namespace (see ``deploy/k8s/``); the
NetworkPolicy there is the egress lockdown the internal Docker network
provides locally.

Shells out to ``kubectl`` (same shape as the Docker runtime's CLI use; no
client library). Exec scoring and live previews still use the control
plane's own Docker daemon.
"""

from __future__ import annotations

import json
import logging
import re
import shutil
import subprocess
import tarfile
import tempfile
import time
from pathlib import Path
from typing import Any

from sandbox.runtime import (
    _DEFAULT_ENV,
    SKILLPACKS_CONTAINER_ROOT,
    SandboxRuntime,
    SnapshotResult,
    SpawnResult,
    _utcnow_iso,
)
from sandbox.spec import SandboxSpec

logger = logging.getLogger(__name__)

DEFAULT_NAMESPACE = "heg-sandboxes"
AGENT = "agent"
KEEPER = "keeper"
SEED = "seed"
#: Env marker on the agent container — ``keeper`` finds the agent's process
#: tree by it (children inherit the environment).
ROLE_ENV = "HEG_ROLE"
_CTRL_DIR = "/heg"

_POD_NAME_RE = re.compile(r"^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
_LABEL_VALUE_RE = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9_.-]{0,61}[A-Za-z0-9])?$")

_SEED_SCRIPT = f"until [ -f {_CTRL_DIR}/ready ]; do sleep 0.2; done"
_KEEPER_SCRIPT = (
    f"trap '' TERM; until [ -f {_CTRL_DIR}/release ]; do sleep 1; done"
)
# $1 = signal name. Signals every process carrying the agent marker.
_KILL_SCRIPT = (
    "for e in /proc/[0-9]*/environ; do "
    f"if tr '\\0' '\\n' < \"$e\" 2>/dev/null | grep -qx '{ROLE_ENV}={AGENT}'; then "
    'p="${e%/environ}"; kill -"$1" "${p#/proc/}" 2>/dev/null; fi; done; true'
)


def qualify_image(image: str, registry: str) -> str:
    """Prefix a bare local image name (``heg-sandbox:latest``) with the
    cluster's registry. Names that already carry a registry host
    (``ghcr.io/...``, ``localhost:5000/...``) pass through."""
    registry = registry.strip().rstrip("/")
    if not registry:
        return image
    first, sep, _ = image.partition("/")
    if sep and ("." in first or ":" in first or first == "localhost"):
        return image
    return f"{registry}/{image}"


def _json_setting(raw: Any, kind: type, name: str) -> Any:
    if isinstance(raw, kind):
        return raw
    text = str(raw or "").strip()
    if not text:
        return kind()
    try:
        value = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError(f"{name} is not valid JSON: {exc}") from exc
    if not isinstance(value, kind):
        raise ValueError(f"{name} must be a JSON {kind.__name__}")  # noqa: TRY004 — config error
    return value


def _literal(value: Any) -> str:
    """Kubernetes expands ``$(VAR)`` in args and env values and reads ``$$``
    as a literal ``$`` — doubling every ``$`` keeps a task prompt containing
    e.g. ``$(WORKSPACE)`` or ``$$(WORKSPACE)`` byte-for-byte."""
    return str(value).replace("$", "$$")


def _skip_unsafe(member: tarfile.TarInfo, dest: str) -> tarfile.TarInfo | None:
    """``tarfile`` "data" filter that drops (instead of aborting on) members
    an agent-written workspace can legitimately contain but that must not be
    recreated on the control plane — absolute/escaping links, devices."""
    try:
        return tarfile.data_filter(member, dest)
    except tarfile.FilterError as exc:
        logger.warning("workspace copy: skipping %r (%s)", member.name, exc)
        return None


class KubernetesRuntime(SandboxRuntime):
    """Pod-backed sandbox lifecycle (see module docstring)."""

    def __init__(
        self,
        *,
        namespace: str = DEFAULT_NAMESPACE,
        kubectl: str = "kubectl",
        context: str | None = None,
        image_registry: str = "",
        image_pull_policy: str = "",
        image_pull_secret: str = "",
        node_selector: dict[str, str] | None = None,
        tolerations: list[dict[str, Any]] | None = None,
        resources: dict[str, dict[str, str]] | None = None,
        pod_start_timeout: float = 600.0,
        artifact_root: str | Path | None = None,
        state_dir: str | Path | None = None,
        host_data_root: str | Path | None = None,
    ) -> None:
        # host_data_root is unused by pods but kept: exec scoring and
        # previews still bind-mount artifacts into local Docker containers
        # through this runtime's ``to_host_path``.
        super().__init__(
            artifact_root=artifact_root,
            state_dir=state_dir,
            host_data_root=host_data_root,
        )
        self.namespace = namespace
        self.kubectl = kubectl
        self.context = context or None
        self.image_registry = image_registry
        self.image_pull_policy = image_pull_policy
        self.image_pull_secret = image_pull_secret
        self.node_selector = dict(node_selector or {})
        self.tolerations = list(tolerations or [])
        self.resources = {k: dict(v) for k, v in (resources or {}).items() if v}
        self.pod_start_timeout = float(pod_start_timeout)
        #: sandbox ids whose workspace already left the pod via snapshot().
        self._snapshotted: set[str] = set()

    # ------------------------------------------------------------------
    # kubectl plumbing
    # ------------------------------------------------------------------

    def _kubectl(
        self,
        args: list[str],
        *,
        check: bool = True,
        timeout: float | None = None,
        stdin: Any = None,
        stdout: Any = None,
        input_text: str | None = None,
    ) -> subprocess.CompletedProcess[Any]:
        argv = [self.kubectl]
        if self.context:
            argv += ["--context", self.context]
        argv += ["-n", self.namespace, *args]
        binary = stdout is not None or stdin is not None
        proc = subprocess.run(
            argv,
            stdin=stdin,
            input=input_text,
            stdout=stdout if stdout is not None else subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=not binary,
            errors=None if binary else "replace",
            timeout=timeout,
            check=False,
        )
        if check and proc.returncode != 0:
            err = proc.stderr
            if isinstance(err, bytes):
                err = err.decode("utf-8", "replace")
            out = proc.stdout if isinstance(proc.stdout, str) else ""
            detail = (err or "").strip() or out.strip()
            raise RuntimeError(
                f"kubectl {' '.join(args[:4])} failed (exit {proc.returncode}): {detail}"
            )
        return proc

    @staticmethod
    def container_name(sandbox_id: str) -> str:
        """Pod name for a sandbox id (``heg-<sandbox_id>``, DNS-1123)."""
        name = f"heg-{sandbox_id}".lower()
        if not _POD_NAME_RE.match(name):
            raise ValueError(
                f"sandbox_id {sandbox_id!r} produces invalid pod name {name!r}"
            )
        return name

    def _pod(self, name: str) -> dict[str, Any] | None:
        proc = self._kubectl(
            ["get", "pod", name, "-o", "json", "--ignore-not-found"],
            check=False,
            timeout=60,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return None
        try:
            return json.loads(proc.stdout)
        except json.JSONDecodeError:
            return None

    def _container_exists(self, name: str) -> bool:
        return self._pod(name) is not None

    @staticmethod
    def _container_state(
        pod: dict[str, Any], container: str, *, init: bool = False
    ) -> dict[str, Any]:
        key = "initContainerStatuses" if init else "containerStatuses"
        for cs in (pod.get("status") or {}).get(key) or []:
            if cs.get("name") == container:
                return cs.get("state") or {}
        return {}

    # ------------------------------------------------------------------
    # network — a Service + NetworkPolicy, owned by deploy/k8s
    # ------------------------------------------------------------------

    def ensure_network(self) -> dict[str, Any]:
        return {
            "network": f"k8s:{self.namespace}",
            "created": False,
            "gateway_container": None,
            "gateway_attached": True,
        }

    def attached_containers(self) -> list[str]:
        proc = self._kubectl(
            [
                "get", "pods", "-l", "app.kubernetes.io/name=heg-sandbox",
                "-o", "jsonpath={.items[*].metadata.name}",
            ],
            check=False,
            timeout=60,
        )
        return sorted(proc.stdout.split()) if proc.returncode == 0 else []

    # ------------------------------------------------------------------
    # lifecycle
    # ------------------------------------------------------------------

    def pod_manifest(self, spec: SandboxSpec) -> dict[str, Any]:
        """The Pod object for ``spec`` (pure — unit-testable)."""
        name = self.container_name(spec.sandbox_id)
        image = qualify_image(spec.image, self.image_registry)
        env = {**_DEFAULT_ENV, **spec.env, ROLE_ENV: AGENT}
        labels = {"app.kubernetes.io/name": "heg-sandbox"}
        for key, value in (("heg.run_id", spec.run_id), ("heg.sandbox_id", spec.sandbox_id)):
            if _LABEL_VALUE_RE.match(value):
                labels[key] = value
        workspace = {"name": "workspace", "mountPath": "/workspace"}
        packs = {"name": "skillpacks", "mountPath": SKILLPACKS_CONTAINER_ROOT}
        ctrl = {"name": "ctrl", "mountPath": _CTRL_DIR}
        # No privilege escalation anywhere; the agent keeps the image's own
        # user (harness images run non-root).
        locked = {"allowPrivilegeEscalation": False, "capabilities": {"drop": ["ALL"]}}
        helper_resources = {
            "requests": {"cpu": "10m", "memory": "16Mi"},
            "limits": {"memory": "128Mi"},
        }
        base: dict[str, Any] = {"image": image, "securityContext": locked}
        if self.image_pull_policy:
            base["imagePullPolicy"] = self.image_pull_policy
        agent: dict[str, Any] = {
            **base,
            "name": AGENT,
            "workingDir": "/workspace",
            "env": [{"name": k, "value": _literal(v)} for k, v in env.items()],
            "volumeMounts": [workspace, {**packs, "readOnly": True}],
        }
        if spec.cmd:
            agent["args"] = [_literal(part) for part in spec.cmd]
        if self.resources:
            agent["resources"] = self.resources
        pod_spec: dict[str, Any] = {
            "restartPolicy": "Never",
            "automountServiceAccountToken": False,
            "enableServiceLinks": False,
            "shareProcessNamespace": True,
            "terminationGracePeriodSeconds": 5,
            "volumes": [
                {"name": "workspace", "emptyDir": {}},
                {"name": "skillpacks", "emptyDir": {}},
                {"name": "ctrl", "emptyDir": {}},
            ],
            "initContainers": [
                {
                    **base,
                    "name": SEED,
                    "command": ["sh", "-c", _SEED_SCRIPT],
                    "resources": helper_resources,
                    "volumeMounts": [workspace, packs, ctrl],
                }
            ],
            "containers": [
                agent,
                {
                    **base,
                    "name": KEEPER,
                    "command": ["sh", "-c", _KEEPER_SCRIPT],
                    "resources": helper_resources,
                    "volumeMounts": [workspace, ctrl],
                },
            ],
        }
        if self.node_selector:
            pod_spec["nodeSelector"] = self.node_selector
        if self.tolerations:
            pod_spec["tolerations"] = self.tolerations
        if self.image_pull_secret:
            pod_spec["imagePullSecrets"] = [{"name": self.image_pull_secret}]
        return {
            "apiVersion": "v1",
            "kind": "Pod",
            "metadata": {
                "name": name,
                "namespace": self.namespace,
                "labels": labels,
                "annotations": {"heg.image": spec.image},
            },
            "spec": pod_spec,
        }

    def _wait_for_seed_container(self, name: str) -> dict[str, Any]:
        """Block until the pod is scheduled, its image pulled and ``seed``
        runs — this is where a cluster autoscaler gets time to add a node."""
        deadline = time.monotonic() + self.pod_start_timeout
        last = "pod not visible yet"
        while True:
            pod = self._pod(name)
            if pod is not None:
                state = self._container_state(pod, SEED, init=True)
                if "running" in state:
                    return pod
                if "terminated" in state:
                    raise RuntimeError(f"pod {name}: seed container exited early")
                status = pod.get("status") or {}
                waiting = (state.get("waiting") or {}).get("reason")
                conds = [
                    c.get("message") or c.get("reason")
                    for c in status.get("conditions") or []
                    if c.get("status") == "False"
                ]
                last = waiting or (conds[0] if conds else status.get("phase", "?"))
                if waiting in ("ErrImageNeverPull", "InvalidImageName"):
                    raise RuntimeError(f"pod {name}: {waiting}")
            if time.monotonic() >= deadline:
                raise RuntimeError(
                    f"pod {name} did not start within "
                    f"{self.pod_start_timeout:.0f}s ({last})"
                )
            time.sleep(1.0)

    def _copy_in(self, name: str, container: str, src: Path, dest: str) -> None:
        """Stream ``src``'s contents into ``dest`` inside the pod."""
        with tempfile.TemporaryFile() as buf:
            with tarfile.open(fileobj=buf, mode="w") as tar:
                for child in sorted(src.iterdir()):
                    tar.add(child, arcname=child.name)
            buf.seek(0)
            self._kubectl(
                [
                    "exec", "-i", name, "-c", container, "--",
                    "tar", "-xf", "-", "-C", dest, "--no-same-owner",
                ],
                stdin=buf,
                timeout=600,
            )

    def _copy_out(self, name: str, container: str, src: str, dest: Path) -> None:
        """Stream ``src`` out of the pod into ``dest`` (created; existing
        files are overwritten). Unsafe members are skipped, never followed."""
        dest.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryFile() as buf:
            self._kubectl(
                ["exec", name, "-c", container, "--", "tar", "-cf", "-", "-C", src, "."],
                stdout=buf,
                timeout=600,
            )
            buf.seek(0)
            with tarfile.open(fileobj=buf, mode="r") as tar:
                tar.extractall(dest, filter=_skip_unsafe)  # noqa: S202 - data filter

    def spawn(self, spec: SandboxSpec) -> SpawnResult:
        name = self.container_name(spec.sandbox_id)
        # remove() deletes without waiting; a re-spawn under the same id
        # (judge retries) may find the old pod still terminating.
        old = self._pod(name)
        if old is not None and (old.get("metadata") or {}).get("deletionTimestamp"):
            self._kubectl(
                ["wait", "--for=delete", f"pod/{name}", "--timeout=120s"],
                check=False,
                timeout=150,
            )
        if self._container_exists(name):
            raise RuntimeError(
                f"refusing to spawn: pod {name!r} already exists "
                "(orchestrator must use unique sandbox_ids)"
            )
        ws = Path(spec.workspace_host_path)
        ws.mkdir(parents=True, exist_ok=True)
        ws = ws.resolve()
        seed_sha: str | None = None
        if spec.seed_host_path is not None:
            from sandbox.seeds import copy_seed

            seed_sha = copy_seed(Path(spec.seed_host_path), ws)

        manifest = self.pod_manifest(spec)
        self._kubectl(
            ["create", "-f", "-"], input_text=json.dumps(manifest), timeout=120
        )
        try:
            pod = self._wait_for_seed_container(name)
            if any(ws.iterdir()):
                self._copy_in(name, SEED, ws, "/workspace")
            # None => no packs for this sandbox (the Docker runtime's
            # repo-tree fallback is a host path the cluster can't see).
            packs = spec.skillpacks_host_path
            if packs is not None and Path(packs).is_dir() and any(Path(packs).iterdir()):
                self._copy_in(name, SEED, Path(packs), SKILLPACKS_CONTAINER_ROOT)
            self._kubectl(
                ["exec", name, "-c", SEED, "--", "touch", f"{_CTRL_DIR}/ready"],
                timeout=60,
            )
        except BaseException:
            # Never leave a half-started pod holding node capacity.
            self._kubectl(
                ["delete", "pod", name, "--ignore-not-found", "--wait=false"],
                check=False,
                timeout=60,
            )
            raise

        uid = str((pod.get("metadata") or {}).get("uid") or name)
        env = {**_DEFAULT_ENV, **spec.env}
        self._write_state(spec, name, uid, env, _utcnow_iso())
        logger.info(
            "spawned sandbox %r as pod %s/%s (image=%s, run=%s)",
            spec.sandbox_id, self.namespace, name, spec.image, spec.run_id,
        )
        return SpawnResult(
            sandbox_id=spec.sandbox_id,
            run_id=spec.run_id,
            container_id=uid,
            container_name=name,
            image=spec.image,
            seed_sha=seed_sha,
        )

    def exec(
        self,
        sandbox_id: str,
        cmd: list[str],
        *,
        check: bool = True,
        timeout: float | None = None,
    ) -> subprocess.CompletedProcess[str]:
        name = self.container_name(sandbox_id)
        return self._kubectl(
            ["exec", name, "-c", AGENT, "--", *[str(part) for part in cmd]],
            check=check,
            timeout=timeout,
        )

    def status(self, sandbox_id: str) -> dict[str, Any]:
        name = self.container_name(sandbox_id)
        base = {"sandbox_id": sandbox_id, "container": name}
        pod = self._pod(name)
        if pod is None:
            return {**base, "status": "missing", "exit_code": None, "running": False}
        state = self._container_state(pod, AGENT)
        if "terminated" in state:
            code = state["terminated"].get("exitCode")
            return {
                **base,
                "status": "exited",
                "exit_code": int(code) if code is not None else None,
                "running": False,
            }
        if "running" in state:
            return {**base, "status": "running", "exit_code": None, "running": True}
        phase = (pod.get("status") or {}).get("phase")
        if phase in ("Failed", "Succeeded"):
            # Pod is over but the agent never reported a state (evicted,
            # node lost) — nothing left to wait for.
            return {**base, "status": "dead", "exit_code": None, "running": False}
        return {**base, "status": "created", "exit_code": None, "running": False}

    def _keeper_alive(self, pod: dict[str, Any]) -> bool:
        return "running" in self._container_state(pod, KEEPER)

    def _signal_agent(self, name: str, signal: str) -> None:
        self._kubectl(
            ["exec", name, "-c", KEEPER, "--", "sh", "-c", _KILL_SCRIPT, "sh", signal],
            check=False,
            timeout=60,
        )

    def stop(self, sandbox_id: str, *, remove: bool = True, timeout: int = 10) -> None:
        """Stop the agent's processes (TERM, then KILL after ``timeout``) but
        keep the pod — ``snapshot()`` still needs it — unless ``remove``."""
        name = self.container_name(sandbox_id)
        pod = self._pod(name)
        if pod is None:
            logger.warning("stop: pod %r not found", name)
            return
        if "running" in self._container_state(pod, AGENT) and self._keeper_alive(pod):
            self._signal_agent(name, "TERM")
            deadline = time.monotonic() + timeout
            while time.monotonic() < deadline:
                if not self.status(sandbox_id)["running"]:
                    break
                time.sleep(0.5)
            else:
                self._signal_agent(name, "KILL")
                for _ in range(20):
                    if not self.status(sandbox_id)["running"]:
                        break
                    time.sleep(0.5)
        if remove:
            self.remove(sandbox_id)

    def _staged_workspace(self, sandbox_id: str) -> Path | None:
        try:
            state = json.loads(
                (self.state_dir / f"{sandbox_id}.json").read_text(encoding="utf-8")
            )
            return Path(state["workspace_host_path"])
        except (OSError, ValueError, KeyError):
            return None

    def remove(self, sandbox_id: str) -> None:
        """Delete the pod (tolerates absence). A pod that was never
        snapshotted gets its /workspace copied back to the staged dir first
        — what a bind mount would have left there."""
        name = self.container_name(sandbox_id)
        pod = self._pod(name)
        if pod is None:
            logger.warning("remove: pod %r not found", name)
            return
        if sandbox_id not in self._snapshotted and self._keeper_alive(pod):
            ws = self._staged_workspace(sandbox_id)
            if ws is not None:
                try:
                    self._copy_out(name, KEEPER, "/workspace", ws)
                except Exception:
                    logger.warning(
                        "remove: could not copy /workspace back from %s", name,
                        exc_info=True,
                    )
        self._snapshotted.discard(sandbox_id)
        self._kubectl(
            ["delete", "pod", name, "--ignore-not-found", "--wait=false"],
            timeout=120,
        )

    def remove_run_containers(self, run_id: str) -> int:
        if not _LABEL_VALUE_RE.match(run_id):
            return 0
        selector = f"heg.run_id={run_id}"
        proc = self._kubectl(
            ["get", "pods", "-l", selector, "-o", "jsonpath={.items[*].metadata.name}"],
            check=False,
            timeout=60,
        )
        names = proc.stdout.split() if proc.returncode == 0 else []
        if names:
            self._kubectl(
                ["delete", "pods", "-l", selector, "--ignore-not-found", "--wait=false"],
                check=False,
                timeout=120,
            )
            logger.info("removed %d orphan pod(s) for run %s", len(names), run_id)
        return len(names)

    def logs(self, sandbox_id: str, *, tail: int = 200) -> str:
        name = self.container_name(sandbox_id)
        proc = self._kubectl(
            ["logs", name, "-c", AGENT, "--tail", str(tail)], check=False, timeout=60
        )
        return proc.stdout or ""

    # ------------------------------------------------------------------
    # artifacts
    # ------------------------------------------------------------------

    def snapshot(self, sandbox_id: str, run_id: str) -> SnapshotResult:
        """Same artifact layout as the Docker runtime; the pod must still
        exist with ``keeper`` running (i.e. before ``remove()``)."""
        name = self.container_name(sandbox_id)
        pod = self._pod(name)
        if pod is None:
            raise RuntimeError(
                f"cannot snapshot {name!r}: pod does not exist (already removed?)"
            )
        artifact_dir = self.artifact_root / run_id / sandbox_id
        workspace_dir = artifact_dir / "workspace"
        transcript_path = artifact_dir / "transcript.log"
        meta_path = artifact_dir / "meta.json"
        artifact_dir.mkdir(parents=True, exist_ok=True)
        if workspace_dir.exists():
            shutil.rmtree(workspace_dir)
        self._copy_out(name, KEEPER, "/workspace", workspace_dir)
        self._snapshotted.add(sandbox_id)

        with transcript_path.open("wb") as fh:
            proc = self._kubectl(
                ["logs", name, "-c", AGENT], stdout=fh, check=False, timeout=300
            )
        if proc.returncode != 0:
            raise RuntimeError(
                f"kubectl logs {name} failed (exit {proc.returncode}); "
                f"partial output in {transcript_path}"
            )

        status = self.status(sandbox_id)
        meta = {
            "sandbox_id": sandbox_id,
            "run_id": run_id,
            "container": name,
            "container_id": (pod.get("metadata") or {}).get("uid", ""),
            "node": (pod.get("spec") or {}).get("nodeName"),
            "status": status["status"],
            "exit_code": status["exit_code"],
            "finished_at": _utcnow_iso(),
        }
        meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
        logger.info("snapshot of %r written to %s", sandbox_id, artifact_dir)
        return SnapshotResult(
            sandbox_id=sandbox_id,
            run_id=run_id,
            artifact_dir=artifact_dir,
            workspace_dir=workspace_dir,
            transcript_path=transcript_path,
            meta_path=meta_path,
        )


def build_runtime(settings: Any) -> SandboxRuntime:
    """The process-wide runtime for ``settings.SANDBOX_BACKEND``."""
    backend = str(getattr(settings, "SANDBOX_BACKEND", "docker") or "docker").lower()
    if backend == "docker":
        return SandboxRuntime(
            artifact_root=settings.ARTIFACT_ROOT,
            host_data_root=getattr(settings, "HOST_DATA_ROOT", "") or None,
        )
    if backend != "kubernetes":
        raise ValueError(
            f"SANDBOX_BACKEND={backend!r} — expected 'docker' or 'kubernetes'"
        )
    resources: dict[str, dict[str, str]] = {"requests": {}, "limits": {}}
    for kind, res, attr in (
        ("requests", "cpu", "K8S_CPU_REQUEST"),
        ("requests", "memory", "K8S_MEMORY_REQUEST"),
        ("limits", "cpu", "K8S_CPU_LIMIT"),
        ("limits", "memory", "K8S_MEMORY_LIMIT"),
    ):
        if value := str(getattr(settings, attr, "") or "").strip():
            resources[kind][res] = value
    return KubernetesRuntime(
        namespace=str(getattr(settings, "K8S_NAMESPACE", "") or DEFAULT_NAMESPACE),
        kubectl=str(getattr(settings, "K8S_KUBECTL", "") or "kubectl"),
        context=str(getattr(settings, "K8S_CONTEXT", "") or "") or None,
        image_registry=str(getattr(settings, "K8S_IMAGE_REGISTRY", "") or ""),
        image_pull_policy=str(getattr(settings, "K8S_IMAGE_PULL_POLICY", "") or ""),
        image_pull_secret=str(getattr(settings, "K8S_IMAGE_PULL_SECRET", "") or ""),
        node_selector=_json_setting(
            getattr(settings, "K8S_NODE_SELECTOR", ""), dict, "K8S_NODE_SELECTOR"
        ),
        tolerations=_json_setting(
            getattr(settings, "K8S_TOLERATIONS", ""), list, "K8S_TOLERATIONS"
        ),
        resources=resources,
        pod_start_timeout=float(
            getattr(settings, "K8S_POD_START_TIMEOUT_SECONDS", 600) or 600
        ),
        artifact_root=settings.ARTIFACT_ROOT,
        host_data_root=getattr(settings, "HOST_DATA_ROOT", "") or None,
    )
