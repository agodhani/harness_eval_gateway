# Flightdeck bridge (experimental)

harness_eval_gateway runs standalone. This optional bridge sends a finished
sandbox to a [Flightdeck](https://github.com/agodhani/agent-gateway) server so
the two products can be compared on the same agent run. With `FLIGHTDECK_URL`
unset nothing calls out and the Flightdeck link is hidden.

## What an export does

From a run page, **Flightdeck →** lists the run's sandboxes. **Send to
Flightdeck** on a finished sandbox:

1. Translates its events into Flightdeck telemetry spans and posts them to
   `POST /api/v1/telemetry/spans` (`llm_response` → `model_call`; tool, shell,
   file and test events → `tool_call`; `context_compacted` → `compaction`).
   Only the agent's own events are sent; the judge phase is left out. Span
   ids derive from the Flightdeck run, sandbox and event ids, so sending
   again adds nothing twice.
2. Replays the actions the agent took through Flightdeck's policy preflight
   (`POST /api/v1/runs/:id/actions/preflight`). Shell commands become
   `shell.exec`, plus `pkg.install`, `net.egress`, `git.push`,
   `git.force_push` and `fs.delete` for what the command contains; file
   events become `fs.read` / `fs.write` / `fs.delete`. Each distinct action is
   checked once. Allowed actions are reported back as executed so
   Flightdeck's taint tracking sees them.
3. Stores the outcome as an append-only `checkpoint` event
   (`stage: "flightdeck_export"`) and shows it on the page: how many actions
   Flightdeck would have allowed, blocked or held for approval, with the rule
   and reason for each, next to Flightdeck's trace summary.

The replay is after the fact: it shows what Flightdeck's policy would have
decided, it does not stop the sandbox from doing anything. Actions come from
the events adapters emit, so a harness that reports less is checked less.

## Setup

| Setting | Meaning |
|---|---|
| `FLIGHTDECK_URL` | Flightdeck API origin. Empty (default) keeps the bridge off. |
| `FLIGHTDECK_WEB_URL` | Flightdeck web origin, for "Open in Flightdeck" links. Optional. |
| `FLIGHTDECK_AGENT_TOKEN` | Token mode: an agent bearer token minted in Flightdeck. |
| `FLIGHTDECK_DEMO` | Demo mode: `true` only against a Flightdeck started with `pnpm demo`. |
| `FLIGHTDECK_AGENT_ID` | Demo mode: which Flightdeck agent to record under (default: first enabled coding agent). |
| `FLIGHTDECK_MAX_ACTIONS` | Actions checked per export (default 200). |

**Individuals (demo mode).** Start Flightdeck with `pnpm demo`, set
`FLIGHTDECK_URL`, `FLIGHTDECK_WEB_URL` and `FLIGHTDECK_DEMO=true`. The bridge
signs in as the demo personas, dispatches a Flightdeck run on a free
agent-ready ticket, mints its own agent token and records the sandbox there.
No Flightdeck setup is needed beyond starting it.

**Teams (token mode).** A platform owner mints an agent token in Flightdeck
(`POST /api/v1/agent-tokens`) and sets it as `FLIGHTDECK_AGENT_TOKEN`. A
developer dispatches a run to that agent in Flightdeck and pastes its run ID
on the Flightdeck page. The bridge never holds a human session, so run
creation, approvals and separation of duties stay in Flightdeck. Trace
totals are not shown in this mode (agent tokens cannot read traces); open the
run in Flightdeck for them.

Under Compose, the API container reaches a Flightdeck on the host at
`http://host.docker.internal:<port>`.

## How the two compare

| | harness_eval_gateway (standalone) | Flightdeck |
|---|---|---|
| Question it answers | Which harness, configuration or model does this task best? | Should this agent run be allowed, and what did it cost and change? |
| Unit of work | An evaluation run: one task across a harness × model matrix | A dispatched run on a real ticket, through review to deploy |
| Execution | Runs the agent itself in isolated Docker sandboxes | Does not run agents; agents call in over REST or MCP |
| Quality signal | Frozen rubric scored by an LLM judge, build/test/coverage signals, generated tests, suite checkers, blind A/B | None today; replay-based evals are on its post-v1 roadmap |
| Model traffic | Own gateway: metering, budgets, replay cache, provider routing | Ingests telemetry (native spans or OTLP JSON) from whatever the agent uses |
| Guardrails | Token, cost and wall-clock budgets; locked sandbox egress | Policy rules per action, approvals (action, plan, two-person), taint tracking, package and egress rules |
| Audit | Append-only event timeline and artifacts | Signed, hash-chained ledger with verification and export |
| Team workflow | Runs, suites, leaderboards, share links | Ticket readiness, reviewer capacity, landing tiers, budgets and spend per change, outcome metrics |

### What Flightdeck adds that standalone does not have

- **A policy verdict per action.** Standalone scores the artifact; Flightdeck
  says whether each command, file write, install and network call was
  allowed, with the rule that decided it. Two harnesses with the same rubric
  score can differ here.
- **Approvals and taint.** Held actions land in Flightdeck's approval queue,
  and reads of untrusted input change what later actions may do.
- **A tamper-evident record** of what the agent did, separate from the
  system that ran it.
- **Organisation context**: who dispatched the run, on which ticket, against
  which budget, and how it fared in review.

### What standalone has that Flightdeck does not

- Running the agent at all: sandboxes, harness adapters, skill packs.
- Any measure of output quality: rubrics, judges, objective signals, suites.
- Side-by-side comparison of harnesses and models on identical inputs.

### Reading the comparison

The two overlap only on tracing and cost. The bridge treats Flightdeck as a
second scoring axis (was the run within policy?) beside the existing one (was
the output good?). If Flightdeck later adopts harness_eval_gateway as its
eval engine, this export is the piece that would run in the other direction:
Flightdeck dispatching a task here and reading the scores back.

## Limits

- Each demo-mode export uses up one agent-ready Flightdeck ticket, because a
  Flightdeck run claims its ticket. "Send again" reuses the same run.
- Policy is replayed once per Flightdeck run; "Send as new run" replays it on
  a fresh run.
- Flightdeck vendors are a fixed list, so harnesses other than Claude Code
  and Codex are recorded as `internal`.
- Harnesses that report a command's outcome as a separate result event
  (Claude Code, Pi) are replayed without an exit code, so an allowed action
  is reported to Flightdeck as succeeded.
- Costs use this product's price table; unpriced and local models report $0.
