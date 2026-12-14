import { expect, test } from "@playwright/test";

/** Saved run templates on /submit and "Add next prompt" on run detail —
 * API mocked, so these run without the backend. */

test("submit: save the form as a template, then load it back", async ({ page }) => {
  const saved: Array<Record<string, unknown>> = [];
  await page.route("**/api/run-templates", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      const row = {
        id: "tpl-1",
        name: body.name,
        description: "",
        spec: body.spec,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      };
      saved.push(row);
      await route.fulfill({ status: 201, json: row });
    } else {
      await route.fulfill({ json: saved });
    }
  });

  await page.goto("/submit");
  const bar = page.getByTestId("run-templates");
  await expect(bar.getByRole("combobox")).toContainText("No saved templates yet");

  const prompt = page.locator("textarea").first();
  await prompt.fill("Build a tiny todo app");
  await bar.getByRole("button", { name: "Save as template" }).click();
  await bar.getByLabel("Template name").fill("Todo baseline");
  await bar.getByRole("button", { name: "Save", exact: true }).click();
  await expect(bar).toContainText('Saved template "Todo baseline"');
  expect(saved).toHaveLength(1);
  expect((saved[0].spec as { task_prompt: string }).task_prompt).toBe(
    "Build a tiny todo app",
  );
  // Saving must not submit the surrounding run form.
  await expect(page).toHaveURL(/\/submit$/);

  await prompt.fill("something else entirely");
  await bar.getByRole("combobox").selectOption("");
  await bar.getByRole("combobox").selectOption("tpl-1");
  await expect(bar).toContainText('Loaded template "Todo baseline"');
  await expect(prompt).toHaveValue("Build a tiny todo app");
});

test("run detail: Add next prompt starts a follow-up turn", async ({ page }) => {
  const runId = "run-multi";
  const base = {
    id: runId,
    task_prompt: "Build a todo app",
    model_name: "m1",
    config: {},
    rubric: null,
    created_at: "2026-01-01T00:00:00Z",
    started_at: "2026-01-01T00:00:00Z",
  };
  const first = {
    id: "aaaaaaaa-0000-0000-0000-000000000001",
    name: "plain",
    harness_config: { adapter: "miniloop", skill_packs: [] },
    status: "done",
    terminal_reason: "agent_done",
    artifact_path: "/data/artifacts/x",
    started_at: "2026-01-01T00:00:00Z",
    finished_at: "2026-01-01T00:01:00Z",
  };
  const second = {
    ...first,
    id: "bbbbbbbb-0000-0000-0000-000000000002",
    name: "plain · turn 2",
    harness_config: {
      adapter: "miniloop",
      skill_packs: [],
      follow_up: {
        turn: 2,
        parent_sandbox_id: first.id,
        root_sandbox_id: first.id,
        prompt: "Add a dark mode",
      },
    },
    status: "running",
    terminal_reason: null,
    artifact_path: null,
    finished_at: null,
  };
  let posted: string | null = null;
  await page.route(`**/api/runs/${runId}`, (route) =>
    route.fulfill({
      json: posted
        ? { ...base, status: "running", finished_at: null, sandboxes: [first, second] }
        : { ...base, status: "done", finished_at: "2026-01-01T00:02:00Z", sandboxes: [first] },
    }),
  );
  await page.route(`**/api/sandboxes/${first.id}/next_prompt`, async (route) => {
    posted = route.request().postDataJSON().prompt;
    await route.fulfill({
      status: 202,
      json: {
        run_id: runId,
        sandbox_id: second.id,
        parent_sandbox_id: first.id,
        turn: 2,
        name: second.name,
      },
    });
  });

  await page.goto(`/runs/${runId}`);
  await page.getByRole("button", { name: "Add next prompt" }).click();
  const form = page.getByTestId("next-prompt-form");
  const send = form.getByRole("button", { name: "Run next prompt" });
  await expect(send).toBeDisabled();
  await form.getByRole("textbox").fill("Add a dark mode");
  await send.click();

  const row = page.getByTestId(`sandbox-row-${second.id}`);
  await expect(row).toContainText("plain · turn 2");
  await expect(row.getByText("turn 2", { exact: true })).toBeVisible();
  expect(posted).toBe("Add a dark mode");
  // The run is executing again — no further turn can be queued meanwhile.
  await expect(page.getByRole("button", { name: "Add next prompt" })).toHaveCount(0);
});
