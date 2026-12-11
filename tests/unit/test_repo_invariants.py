"""Repo-wide rules enforced by scanning the source tree.

These replace prose in AGENTS.md / README: a rule that can be checked lives
here (or in the ruff config), not in instructions.
"""

from __future__ import annotations

import ast
import re
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE_DIRS = (
    "adapters", "api", "benchmark_suites", "db", "evaluator", "gateway",
    "orchestrator", "sandbox", "scoring", "skillpack_import",
)

#: The only code allowed to remove event rows: junk-run hard delete.
EVENT_MUTATION_ALLOWED = {("api/routers/runs.py", "_hard_delete_run")}

#: Model traffic leaves through the gateway only.
PROVIDER_HOSTS = re.compile(
    r"api\.openai\.com|api\.anthropic\.com|openrouter\.ai|bedrock-runtime|:11434"
)
PROVIDER_SDKS = {"openai", "anthropic", "boto3", "botocore", "litellm", "ollama"}
#: api/config.py only names the local Ollama URL for the health probe.
PROVIDER_HOST_ALLOWED = {"api/config.py"}

ROOT_INSTRUCTIONS_MAX_BYTES = 2048


def _sources() -> Iterator[tuple[str, ast.Module]]:
    for top in SOURCE_DIRS:
        for path in sorted((ROOT / top).rglob("*.py")):
            rel = path.relative_to(ROOT).as_posix()
            yield rel, ast.parse(path.read_text(encoding="utf-8"), filename=rel)


def _is_event_mutation(node: ast.Call) -> bool:
    func = node.func
    name = func.id if isinstance(func, ast.Name) else getattr(func, "attr", None)
    if name not in {"delete", "update"} or not node.args:
        return False
    target = node.args[0]
    return isinstance(target, ast.Name) and target.id == "Event"


def _calls_with_owner(tree: ast.Module) -> Iterator[tuple[str, ast.Call]]:
    def visit(node: ast.AST, owner: str) -> Iterator[tuple[str, ast.Call]]:
        if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            owner = node.name
        if isinstance(node, ast.Call):
            yield owner, node
        for child in ast.iter_child_nodes(node):
            yield from visit(child, owner)

    yield from visit(tree, "<module>")


def test_events_are_append_only() -> None:
    offenders = [
        f"{rel}:{call.lineno} in {owner}"
        for rel, tree in _sources()
        for owner, call in _calls_with_owner(tree)
        if _is_event_mutation(call) and (rel, owner) not in EVENT_MUTATION_ALLOWED
    ]
    assert not offenders, (
        "events are append-only; write a correcting event instead of "
        f"UPDATE/DELETE: {offenders}"
    )


def test_model_traffic_only_leaves_through_the_gateway() -> None:
    offenders = []
    for rel, tree in _sources():
        if rel.startswith("gateway/"):
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                if (
                    "\n" not in node.value  # docstrings may name a host
                    and PROVIDER_HOSTS.search(node.value)
                    and rel not in PROVIDER_HOST_ALLOWED
                ):
                    offenders.append(f"{rel}:{node.lineno} provider host {node.value!r}")
                continue
            else:
                continue
            for name in names:
                if name.split(".")[0] in PROVIDER_SDKS:
                    offenders.append(f"{rel}:{node.lineno} imports {name}")
    assert not offenders, f"call models via the gateway, not a provider: {offenders}"


def test_root_instructions_stay_small() -> None:
    """Instructions grow by accretion; anything checkable belongs in a test."""
    size = (ROOT / "AGENTS.md").stat().st_size
    assert size <= ROOT_INSTRUCTIONS_MAX_BYTES, (
        f"AGENTS.md is {size} bytes (max {ROOT_INSTRUCTIONS_MAX_BYTES}): turn the "
        "new rule into a lint or test instead of prose"
    )


def test_markdown_links_to_repo_files_resolve() -> None:
    broken = []
    for doc in (ROOT / "AGENTS.md", ROOT / "README.md"):
        for target in re.findall(r"\]\((?!https?://|#|mailto:)([\w./-]+)[)#]", doc.read_text()):
            if not (doc.parent / target).exists():
                broken.append(f"{doc.name} -> {target}")
    assert not broken, broken
