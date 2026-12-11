---
name: audit-repo
description: Audit a repo's agent-facing text (AGENTS.md, rules, skills, architecture docs), move what can be checked into lints, types and tests, then run a blinded ablation to decide which remaining text is kept. Use when asked to audit, prune or shrink repo instructions or docs.
---

# audit-repo

Text is kept only when no check can replace it and an experiment shows it helps.

## 1. Inventory

`python3 <skill>/scripts/inventory.py . --sections AGENTS.md <other big files>`
prints every agent-facing file with its bytes, and bytes per section. Pass
`--data <dir>` for text the product loads as data (presets, templates).

Classify each claim (per section for large files) as:

- **restates** code or types: delete.
- **enforceable**: write the lint, type or test, watch it fail on a violation
  you plant, then delete the prose.
- **judgment**: keep candidate, one or two lines.

Check that a "rule" is true before enforcing it. A rule the code already
breaks is either a bug to fix or an exception to write into the check.

## 2. Enforce, then prune

Order matters: the check lands and passes before the prose goes. Add a size
cap test on the root instruction file so it cannot grow back. Search code,
comments and UI for references to every file you delete.

## 3. Ablation

Write and commit the pre-registration before any run: conditions, tasks,
scoring, prune rule, leak rule.

- **Tasks**: 1 or 2 real past fixes. Base tree is the fix's parent; the task
  text describes the bug, not the fix.
- **Conditions**: A full text, B domain-only, C minimal root file. Trees differ
  only in the text under test.
- **Replicates**: 3 fresh sessions per condition per task, under opaque ids.
- **Isolation**: hand each session its tree as a tarball, extracted to a new
  path, in a session not scoped to the repo. A session scoped to the repo gets
  the default branch's root instructions injected whatever is checked out. Run
  one canary pilot to confirm what the platform injects.
- **Leak audit**: for each transcript list instruction and doc files opened by
  a tool, separately from text the platform injected. Discard and rerun once
  any run that read text outside its condition.
- **Scoring**: probe tests the session never saw, the existing suites, lint,
  and whether the diff's own test fails on the base tree; plus a judge on a
  different model that sees only the diff, relabelled, with no branch, SHA,
  session id or notes.
- **Prune rule**: default is median per condition; start from the smallest
  set, keep a larger set only if it beats the kept set by 2 or more of 20
  points; ties go to the smaller set.

## 4. Report

Scorecard per run and per condition, files never opened, where text helped or
hurt, and what was deleted. A failure seen in two or more runs becomes a test
or lint, not a new instruction.
