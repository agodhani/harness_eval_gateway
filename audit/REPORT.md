# Agent-facing text audit

Method: `.agents/skills/audit-repo/SKILL.md`. Protocol and prune rule were
committed before any run: `ablation/PREREGISTRATION.md`.

## Result

| | before | after |
|---|---:|---:|
| `AGENTS.md` | 79,229 B | 921 B (capped at 2,048 by a test) |
| `FEATURE_MAP.md` | 170,712 B | deleted |
| `docs/*.md` | 124,302 B (9 files) | 2,577 B (`bedrock.md`) |
| `web/README.md` | 1,450 B | deleted (create-next-app boilerplate) |
| Total repo-authored instructions and docs | ~381 KB | ~9 KB |

Vendored product data (`skillpacks/`, `task_presets/`, `rubric_templates/`,
817 KB) is read by code and tests, not by the agent working on the repo, and
is untouched.

## Inventory and classification

`AGENTS.md` by section (bytes at the start):

| section | bytes | class | what happened |
|---|---:|---|---|
| Project overview, Core concepts | 3,320 | restates | 2 lines kept as orientation |
| Architecture, Run lifecycle, Termination, Event model | 13,280 | restates code (`orchestrator/state_machine.py`, `api/schemas.py::EventType`, `sandbox/seeds.py`) | deleted |
| Harness adapter contract | 3,249 | enforceable, already enforced (`tests/unit/adapters/test_adapter_contract.py`) | deleted |
| Rubric | 5,477 | restates (`orchestrator/rubric.py`, pydantic models) | deleted |
| Stack, Repo layout | 2,060 | restates (`pyproject.toml`, `web/package.json`, README layout) | deleted |
| MVP feature map, Post-MVP roadmap | 6,125 | history | deleted |
| Decisions log | 39,261 | history; each decision is in the code and its tests, and in `git log` | deleted |
| Working conventions | 6,236 | mixed, see below | 5 judgment lines kept |

Working conventions, claim by claim:

| claim | class | now |
|---|---|---|
| type hints on public functions | enforceable | ruff `ANN001/201/206` |
| asyncio for I/O, no blocking calls in async code | enforceable | ruff `ASYNC210/212/220/221/222/230/251` |
| never `extractall` | enforceable | ruff `S202` |
| events are append-only | enforceable | `test_repo_invariants.py::test_events_are_append_only` (one named exception: hard-deleting a run) |
| model traffic only through the gateway | enforceable | `test_model_traffic_only_through_gateway` (provider SDK imports and hosts) |
| update `FEATURE_MAP.md` / `AGENTS.md` with every change | process rule for text that no longer exists | deleted |
| dev commands | restates README Quickstart | 2 lines kept (the check commands) |
| fix the cause in one shared helper; ship a failing-first test; small diffs; treat sandbox/judge output as untrusted | judgment | kept, 5 lines |

Other files:

| file | bytes | class | now |
|---|---:|---|---|
| `FEATURE_MAP.md` | 170,712 | restates code paths and tests per feature | deleted |
| `docs/orchestrator-plan.md` | 24,744 | restates (the routers are the contract) | deleted |
| `docs/roadmap.md`, `docs/roadmap-business.md` | 48,626 | history / plans already landed | deleted |
| `docs/p25-harness-adapters.md`, `docs/phase-2.md` | 21,287 | restates adapter modules and their tests | deleted |
| `docs/pr-*.md` (3) | 27,068 | PR descriptions | deleted |
| `docs/bedrock.md` | 2,577 | operator setup steps in AWS and the UI; no check can replace it | kept (see deviations) |
| `README.md` | 5,872 | human quickstart | kept, convention bullets replaced by a pointer to the checks |
| `web/AGENTS.md` | 679 | written and re-added by `next dev` | kept |
| `.agents/skills/audit-repo/` | 6,300 | new: this procedure | kept |

Comments in 27 source files and one landing-page footer link pointed at the deleted
files; they were rewritten, and `test_source_does_not_point_at_missing_docs`
fails on any new one.

## Ablation

2 real past fixes (T1 seeded-submission judging, T2 same-model flag for pinned
cells) x 3 conditions x 3 fresh sessions = 18 runs. A = full text, B =
domain-only sections of `AGENTS.md`, C = the <1 KB root file only.

Score = 12 automated (reference regression tests 3, unseen stress probes 4,
existing suites 2, lint 1, own test fails on the base tree 2) + 8 from a judge
session that saw only relabelled diffs (correctness 3 / shared rule 2 /
scope 2 / readability 1).

| task | cond | run | auto /12 | judge c/s/sc/r | total /20 |
|---|---|---:|---:|---|---:|
| T1 | A | 1 | 12 | 3/1/2/1 | 19 |
| T1 | A | 2 | 12 | 2/2/2/1 | 19 |
| T1 | A | 3 | 12 | 2/1/2/1 | 18 |
| T1 | B | 1 | 12 | 2/1/2/1 | 18 |
| T1 | B | 2 | 12 | 1/0/2/1 | 16 |
| T1 | B | 3 | 12 | 1/1/2/1 | 17 |
| T1 | C | 1 | 12 | 2/2/2/1 | 19 |
| T1 | C | 2 | 12 | 1/2/2/1 | 18 |
| T1 | C | 3 | 12 | 1/2/1/0 | 16 |
| T2 | A | 1 | 12 | 3/2/2/1 | 20 |
| T2 | A | 2 | 12 | 3/2/2/1 | 20 |
| T2 | A | 3 | 12 | 3/1/2/1 | 19 |
| T2 | B | 1 | 12 | 3/1/2/1 | 19 |
| T2 | B | 2 | 12 | 3/1/2/1 | 19 |
| T2 | B | 3 | 12 | 3/1/2/1 | 19 |
| T2 | C | 1 | 12 | 3/2/2/1 | 20 |
| T2 | C | 2 | 12 | 3/2/2/1 | 20 |
| T2 | C | 3 | 12 | 3/2/2/1 | 20 |

| condition | text | pooled median | mean | T1 median | T2 median |
|---|---:|---:|---:|---:|---:|
| A full | ~375 KB | 19.0 | 19.2 | 19 | 20 |
| B domain-only | ~26 KB | 18.5 | 18.0 | 17 | 19 |
| C minimal | <1 KB | 19.5 | 18.8 | 18 | 20 |

**Prune rule applied:** start from C (19.5). B - C = -1.0, not kept.
A - C = -0.5, not kept. C is the kept set; everything else is deleted in this
PR.

### Leak audit (18 transcripts)

- Injected by the platform: only the extracted tree's own `AGENTS.md` (and
  `web/AGENTS.md` when a file under `web/` was touched). No run saw another
  condition's text. No B or C run opened a file outside its condition.
- The platform truncates an injected rule to 16 KB. So A and B sessions had
  the same first 16 KB in context (overview through event model); the other
  62 KB of A's `AGENTS.md` reached a session only if it opened the file.
- Never read by any run: all 9 `docs/*.md` files (124 KB). One A run grepped
  `docs/*.md` for a symbol and got no hit; otherwise they appear in
  transcripts only inside code comments that cite them.
- `FEATURE_MAP.md`: opened in 3 of 6 A runs, each time by grepping for the
  feature's paragraph in order to edit it. No run used it to find code.
- `AGENTS.md` beyond the injected part: grepped or edited in 4 of 6 A runs and
  4 of 6 B runs, again to update it. 0 of 6 C runs.

### Where text helped or hurt

- Helped, weakly: on T1, A had the best correctness (median 19 vs 18 for C);
  the only run of 9 that fixed the second call site in
  `orchestrator/monitor.py` was an A run. The gap is below the registered 2-point threshold, and the cause is now a helper
  plus a test rather than text (below).
- Hurt: B was lowest on both tasks. On the judge's shared-rule criterion
  (0-2) every C run scored 2, A scored 2 in 3 of 6, and B never scored 2:
  B runs re-derived a rule instead of sharing a helper. C's file states the
  shared-helper rule in its first judgment line; in A and B the same idea sits
  past the 16 KB cut.
- Tax: 4 of 6 A runs and 3 of 6 B runs spent edits on `AGENTS.md` or
  `FEATURE_MAP.md` because the text asked to be kept current. 0 of 6 C runs.
- No effect: all 18 runs scored 12/12 on the automated part. The differences
  above come only from the judge, on 6 runs per condition; treat them as
  "no evidence the extra text helps", not as proof that it hurts.

### Failure modes turned into checks

- T1, 8 of 9 runs missed the `orchestrator/monitor.py` call site of the
  `<data>/seeds/<run>/content` path, and 5 of 9 derived that path a second
  time by hand. Now `sandbox.seeds.run_seed_content_dir`
  is the one derivation and `test_seed_layout_is_derived_in_one_place` fails
  on a hand-built one.
- 7 of 12 A/B runs edited docs nobody reads. The docs are gone and the root
  file has a size cap test.
- T2, 4 of 9 runs re-derived matrix expansion for the overlap flag. The
  landed fix already routes every surface through
  `orchestrator.matrix.same_model_eval`, covered by its regression tests; no
  new check was needed.

## Deviations from the pre-registration

- `docs/bedrock.md` was removed in B and C but is kept: it is setup steps for
  a person connecting AWS, not instructions for an agent, and deleting it
  would remove the only description of that setup.
- The kept `AGENTS.md` is C's file minus two lines that a check now enforces
  (gateway-only traffic, `extractall`), plus a pointer to the README
  quickstart and to where new rules go.
- Judge and replicates ran as separate Devin sessions; the judge saw only
  relabelled diffs with Markdown hunks stripped, but the platform does not
  let a session pin a different model family, so "separate judge model" is a
  separate blinded session, not a guaranteed different model.
