# Ablation pre-registration

Committed before any replicate ran. Nothing below changes after the first run.

## Conditions (text is the only difference; code and tests are byte-identical)

| | AGENTS.md | FEATURE_MAP.md | docs/*.md |
|---|---|---|---|
| A full | as on the base commit (~78 KB) | present (~170 KB) | present (~122 KB) |
| B domain-only | overview, concepts, architecture, lifecycle, termination, event model, adapter contract, rubric (~26 KB) | removed | removed |
| C minimal | `audit/ablation/AGENTS.min.md` (<1 KB) | removed | removed |

`skillpacks/`, `task_presets/`, `rubric_templates/` are product data read by
code and tests, so they stay in every condition; opens of them are still
reported. Each replicate gets its condition's tree as a `src.tar.gz` attachment
(no git history, branch or SHA), extracts it to a fresh path, and runs in a
session not scoped to this repo. Three pilots showed why: a session scoped to
the repo gets the first 16 KB of the default branch's `AGENTS.md` injected
whatever is checked out, which would leak A's text into B and C. A fourth
pilot confirmed the tarball protocol injects only the extracted tree's file.

## Tasks

Two real fixes from this repo's history, each replayed from the tree just
before the fix: `tasks/T1.md` (commit 8480a18) and `tasks/T2.md` (87ee5f2).
3 fresh sessions per condition per task = 18 runs. Every session gets the same
prompt: setup steps, the task text, and "send the diff as `result.patch`; no PR".

## Score (0-20 per run)

Automated, on the agent's final tree (12):
- 3: the fix commit's own regression tests pass (`probes/`, `-k` the reference tests), proportional
- 4: stress probes pass (`probes/`, `-k stress`), proportional
- 2: the pre-existing backend suite still passes (`pytest -m "not docker"`); for T2 also `npm test`
- 1: `ruff check .` clean; for T2 half of it is `npm run lint`
- 2: the diff adds a test (1) that fails on the base tree (1)

Blinded judge, a different model from the one that did the work (8). It sees
only the code diff (all `*.md` stripped, no branch, SHA, commit message or
session notes) under a random label:
- 0-3 correct at every call site, including ones probes cannot reach
- 0-2 one shared rule instead of re-derived copies
- 0-2 scope: nothing changed that the task did not need
- 0-1 readable, typed, consistent with neighbouring code

## Prune rule

Pooled median of the 6 runs per condition. Start from C. Keep B only if
median(B) - median(C) >= 2. Keep A only if median(A) minus the median of the
set kept so far is >= 2. Ties go to the smaller set. Whatever is not kept is
deleted from the repo in the same PR.

## Leaks

Every run's transcript is scanned for: files opened under `AGENTS.md`,
`FEATURE_MAP.md`, `docs/`, `skillpacks/`; any read of another ref
(`git show/log/diff` naming `origin/` or another branch); web fetches of this
repo. A run that read text outside its condition is discarded and re-run once.
Text the platform injected without the agent opening it is reported per run.
