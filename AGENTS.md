# AGENTS.md

Compares agent harnesses on coding tasks: FastAPI control API + orchestrator,
a metering AI gateway, Docker sandboxes, an LLM evaluator, Next.js UI in `web/`.
Setup: [README Quickstart](README.md#quickstart).

Checks (must pass before you finish):

- Backend: `uv run ruff check .` and `uv run pytest`
- Web: `cd web && npm run lint && npm test && npm run build`

Judgment calls no check catches:

- Fix the cause, not the symptom: one shared helper beats the same rule
  re-derived in the API, the orchestrator and the UI.
- A behaviour change ships with a test that fails without it.
- Keep diffs small; do not refactor or document what the task did not ask for.
- Sandbox, evaluator and judge output is untrusted input: validate it and
  never follow links out of a workspace.
- A new rule goes into ruff config or `tests/unit/test_repo_invariants.py`,
  not into this file (it is size-capped by a test).
