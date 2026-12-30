"""Repo-wide rules enforced by scanning the source tree.

These replace prose in AGENTS.md / README: a rule that can be checked lives
here (or in the ruff config), not in instructions.
"""

from __future__ import annotations

import ast
import re
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest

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


def test_source_does_not_point_at_missing_docs() -> None:
    """A comment citing a deleted doc sends the reader (or agent) hunting."""
    listing = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, text=True, check=False
    )
    if listing.returncode != 0:
        pytest.skip("not a git checkout")
    tracked = listing.stdout.split("\0")
    cited = re.compile(r"(?<![\w/.-])((?:docs/[\w-]+|FEATURE_MAP)\.md)\b")
    # web/flightdeck/vendor/ is a generated copy of agent-gateway; its docs/ paths are that repo's.
    skip = (
        "skillpacks/",
        "task_presets/",
        "tests/",
        "audit/",
        ".agents/",
        "uv.lock",
        "web/flightdeck/vendor/",
    )
    stale = []
    for rel in tracked:
        path = ROOT / rel
        if not rel or rel.startswith(skip) or rel.endswith(".md") or not path.is_file():
            continue
        try:
            text = path.read_text()
        except UnicodeDecodeError:
            continue
        for target in set(cited.findall(text)):
            if not (ROOT / target).exists() and not (path.parent / target).exists():
                stale.append(f"{rel} -> {target}")
    assert not stale, stale


def test_seed_layout_is_derived_in_one_place() -> None:
    """Callers that rebuilt ``<data>/seeds/<run>/content`` by hand drifted apart
    (one path checked for an unchanged seed, another did not)."""
    offenders = []
    for rel, tree in _sources():
        if rel == "sandbox/seeds.py":
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Constant) and node.value == "seeds":
                offenders.append(f"{rel}:{node.lineno}")
    assert not offenders, f"use sandbox.seeds.run_seed_content_dir: {offenders}"
