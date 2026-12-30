# Product shell: Harness Eval + Flightdeck (experimental branch)

One product bar, two applications:

- **Harness Eval** — this repo's own pages (`/dashboard`, `/submit`, `/runs`, …), unchanged.
- **Flightdeck** — the web UI of [agent-gateway](https://github.com/agodhani/agent-gateway), served under `/flightdeck/*`.

They stay separate applications. Each has its own root layout, stylesheet and
navigation; switching tabs is a full page load. `main` does not carry any of
this: Harness Eval there is standalone.

## Try it

```bash
cd web && npm ci && npm run dev     # http://localhost:3000
```

Open the **Flightdeck** tab. With no Flightdeck server running the tab shows
built-in demo data (a banner says so), which is enough to click through every
page.

For live data, start a Flightdeck server next to it:

```bash
# in a checkout of agodhani/agent-gateway (Node 22, pnpm 10.11.0)
pnpm install && pnpm demo           # API on http://127.0.0.1:4000
```

Reload the Flightdeck tab: the banner goes away and the sign-in screen offers
the demo personas.

| Setting | Where | Meaning |
|---|---|---|
| `FLIGHTDECK_URL` | web server env, read per request | Flightdeck API origin the `/flightdeck-api` proxy forwards to. Default `http://127.0.0.1:4000`. |
| `NEXT_PUBLIC_FLIGHTDECK_MODE` | web build env | `live` or `demo` pins the mode. Unset probes the server and falls back to demo data. |

## How it is put together

- `web/flightdeck/vendor/` is a generated copy of agent-gateway's
  `apps/web/src` and `packages/contracts/src`. Do not edit it; change
  agent-gateway and re-run `node scripts/sync-flightdeck.mjs <checkout>` from
  `web/`. `vendor/UPSTREAM.json` records the commit it came from. The script
  makes four mechanical changes: API paths go through `/flightdeck-api`, the
  Vite mock flag becomes a runtime flag, `./x.js` import specifiers lose the
  extension, and bare `useRef<T>()` calls get an initial value for React 19.
- `web/app/(flightdeck)/` is Flightdeck's root layout and one catch-all page;
  Flightdeck's own React Router handles everything below `/flightdeck`.
  `web/app/(eval)/` holds the Harness Eval pages, moved there unchanged so the
  two apps can have separate root layouts.
- `web/app/flightdeck-api/[...path]/route.ts` proxies to the Flightdeck server
  so its session cookie and event stream are same-origin. It refuses requests
  whose `Origin` is not this app, since Flightdeck's own cross-origin check
  cannot see the browser's origin through a proxy.
- Demo mode uses Flightdeck's own mock service worker and fixtures, scoped to
  `/flightdeck/`.

## Limits

- Flightdeck's UI is written for React 18 and runs here on React 19. Every
  page renders and the e2e suite loads each one, but upstream does not test
  that combination.
- The two apps do not share data. A Harness Eval run does not appear in
  Flightdeck; the optional bridge on branch `devin/1797017263-flightdeck-eval`
  (PR #71) is what sends a finished sandbox across, and it is not part of
  this branch.
- Demo-mode data is fixtures from agent-gateway, not anything measured here.

## How Flightdeck compares with the AI gateway in this repo

| | AI gateway (`gateway/`) | Flightdeck |
|---|---|---|
| Sits between | a sandboxed agent and the model provider | an agent and the actions it wants to take |
| Sees | every model call: tokens, cache, latency, cost, failures | actions the agent declares (shell, file, network, git, package install), plus telemetry it is sent |
| Enforces | token and cost budgets per run and per sandbox, at the request | policy rules, approvals and taint holds, at preflight |
| Can it be bypassed | no — sandbox egress is locked to the gateway | yes — agents must cooperate and call preflight; it is not a sandbox |
| Runs agents | no (the orchestrator does, in Docker) | no (agents connect over REST or MCP) |
| Judges output quality | no (the evaluator does, against the rubric) | no |
| Audit trail | append-only events in Postgres | signed, hash-chained ledger with checkpoints and export |
| Organisation features | none: one user's runs | people, teams, personas, review capacity, approvals inbox, spend by team |

In short: the gateway answers "what did the model traffic cost and did it stay
in budget", Harness Eval on top of it answers "which harness, config or model
did the task best", and Flightdeck answers "was the agent allowed to do that,
who approved it, and can we prove it later". The overlap is cost and traces.
Neither replaces the other: Flightdeck has no sandbox and no scoring, and the
gateway has no policy, approvals or organisation model.
