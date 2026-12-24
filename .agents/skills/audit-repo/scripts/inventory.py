#!/usr/bin/env python3
"""List agent-facing text in a repo with byte sizes, per file and per section.

Usage: inventory.py [repo_root] [--sections FILE ...] [--data DIR ...] [--json]

--data names directories of text the product reads as data (task presets,
prompt templates); they are counted as vendored, not as docs to prune.
Symlinks and paths outside the checkout are never read.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path

#: (kind, regex on the repo-relative posix path). First match wins.
KINDS: list[tuple[str, str]] = [
    ("vendored", r"^(skillpacks|vendor|third_party)/"),
    ("root-instructions", r"^(AGENTS|CLAUDE|GEMINI)\.md$|^\.cursorrules$|^\.windsurfrules$"),
    ("nested-instructions", r"(^|/)(AGENTS|CLAUDE|GEMINI)\.md$"),
    ("rules", r"^\.(cursor|windsurf|devin|github)/(rules/|copilot-instructions)"),
    ("skill", r"(^|/)(\.agents|\.claude|\.devin|\.codex)/(skills|commands)/|(^|/)SKILL\.md$"),
    ("doc", r"\.(md|mdx|mdc|rst|txt)$"),
]
TEXT = re.compile(r"\.(md|mdx|mdc|rst|txt)$|^\.cursorrules$|^\.windsurfrules$")


def tracked(root: Path) -> list[str]:
    out = subprocess.run(
        ["git", "-C", str(root), "ls-files", "-z"], check=True, capture_output=True
    ).stdout
    return [p for p in out.decode().split("\0") if p]


def kind_of(path: str, data: tuple[str, ...] = ()) -> str | None:
    if not TEXT.search(path) and "/skills/" not in path:
        return None
    if any(path == d or path.startswith(d + "/") for d in data):
        return "vendored"
    for kind, pattern in KINDS:
        if re.search(pattern, path):
            return kind
    return None


def sections(path: Path) -> list[tuple[str, int]]:
    """(heading, bytes) for each `#`/`##` section, code fences respected."""
    result: list[tuple[str, int]] = []
    title, size, fence, indent = "(preamble)", 0, "", 0
    for line in path.read_bytes().splitlines(keepends=True):
        text = line.decode("utf-8", "replace")
        marker = re.match(r"( *)(`{3,}|~{3,})", text)
        if marker and not fence:
            indent, fence = len(marker.group(1)), marker.group(2)
        elif (
            marker
            and marker.group(2).startswith(fence)
            and len(marker.group(1)) <= indent + 3  # deeper is code inside the block
            and not text.strip().strip("`~")
        ):
            fence = ""
        if not fence and re.match(r"#{1,2} ", text):
            if size:
                result.append((title, size))
            title, size = text.strip(), 0
        size += len(line)
    if size:
        result.append((title, size))
    return result


def regular_file_inside(root: Path, rel: str) -> Path | None:
    """The file to read, or None for a symlink or anything outside ``root``."""
    path = root / rel
    if path.is_symlink() or not path.is_file() or not path.resolve().is_relative_to(root):
        return None
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", default=".")
    parser.add_argument("--sections", nargs="*", default=[], metavar="FILE")
    parser.add_argument("--data", nargs="*", default=[], metavar="DIR")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    root = Path(args.root).resolve()

    data = tuple(d.strip("/") for d in args.data)
    files = [
        {"path": p, "kind": k, "bytes": path.stat().st_size}
        for p in tracked(root)
        if (k := kind_of(p, data)) and (path := regular_file_inside(root, p))
    ]
    files.sort(key=lambda f: (-f["bytes"], f["path"]))
    by_section = {
        f: sections(path) for f in args.sections if (path := regular_file_inside(root, f))
    }

    if args.json:
        print(json.dumps({"files": files, "sections": by_section}, indent=1))
        return
    totals: dict[str, list[int]] = {}
    for f in files:
        count = totals.setdefault(f["kind"], [0, 0])
        count[0] += 1
        count[1] += f["bytes"]
    print("| kind | files | bytes |\n|---|---:|---:|")
    for kind, (n, size) in sorted(totals.items(), key=lambda kv: -kv[1][1]):
        print(f"| {kind} | {n} | {size:,} |")
    print("\n| file | kind | bytes |\n|---|---|---:|")
    for f in files:
        if f["kind"] != "vendored":
            print(f"| `{f['path']}` | {f['kind']} | {f['bytes']:,} |")
    for name, rows in by_section.items():
        print(f"\n### `{name}` by section\n\n| section | bytes |\n|---|---:|")
        for title, size in rows:
            print(f"| {title.lstrip('# ')} | {size:,} |")


if __name__ == "__main__":
    main()
