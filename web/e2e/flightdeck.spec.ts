import { expect, test } from "@playwright/test";

const RUN = "3f2c9c1e-5d0b-4d5e-9a57-2f1d8f0f7a11";
const SANDBOX = "9d0e7a52-2c53-4f0e-8d0a-6f6b5f3f1c22";
const FD_RUN = "run_01M6ZRM5704A8C65BZETKCXCSV";

const report = {
  sandbox_id: SANDBOX,
  flightdeck_run_id: FD_RUN,
  flightdeck_agent_id: "agent_01M4JGMRM02N1G8DBV1F8FERG6",
  run_url: `http://flightdeck.test/runs/${FD_RUN}`,
  mode: "demo",
  exported_at: "2026-01-01T00:00:00Z",
  spans: { sent: 8, accepted: 8, duplicates: 0, rejected: 0 },
  policy: {
    replayed: 6, allow: 3, deny: 2, require_approval: 1, skipped: 0,
    compliance_pct: 50, taint: "clean",
    findings: [
      { kind: "pkg.install", target: "left-pad", effect: "deny", rule_id: "default:package-safety", reason: "Package absent from registry snapshot", approval_mode: null },
      { kind: "fs.write", target: ".github/workflows/ci.yml", effect: "require_approval", rule_id: "ci-edits", reason: "ci-edits", approval_mode: "action" },
    ],
  },
  trace_summary: { modelCalls: 2, toolCalls: 5, toolErrors: 1, peakContextTokens: 1200, cacheHitPct: 16.67 },
};

function sandbox(withReport: boolean, exportable = true) {
  return {
    sandbox_id: SANDBOX, name: "baseline", adapter: "miniloop", model: "qwen2.5-coder:3b",
    status: exportable ? "done" : "running", exportable, report: withReport ? report : null,
  };
}

test("demo mode sends a sandbox and shows Flightdeck's policy verdict", async ({ page }) => {
  let sent = false;
  await page.route("**/api/flightdeck", (route) =>
    route.fulfill({ json: { enabled: true, mode: "demo", url: "http://fd", web_url: null, reachable: true, detail: null } }));
  await page.route(`**/api/flightdeck/runs/${RUN}`, (route) =>
    route.fulfill({ json: { run_id: RUN, sandboxes: [sandbox(sent)] } }));
  await page.route(`**/api/flightdeck/sandboxes/${SANDBOX}/export`, (route) => {
    expect(route.request().postDataJSON()).toEqual({});
    sent = true;
    return route.fulfill({ json: report });
  });

  await page.goto(`/runs/${RUN}/flightdeck`);
  await expect(page.getByText("Not sent")).toBeVisible();
  await page.getByRole("button", { name: "Send to Flightdeck" }).click();
  await expect(page.getByText("2 of 6 actions blocked")).toBeVisible();
  await expect(page.getByText("left-pad")).toBeVisible();
  await expect(page.getByText("Needs approval")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in Flightdeck ↗" })).toHaveAttribute("href", report.run_url);
  await expect(page.getByRole("button", { name: "Send again" })).toBeVisible();

  await page.reload();
  await expect(page.getByText("2 of 6 actions blocked")).toBeVisible();
});

test("token mode needs a valid Flightdeck run ID", async ({ page }) => {
  await page.route("**/api/flightdeck", (route) =>
    route.fulfill({ json: { enabled: true, mode: "token", url: "http://fd", web_url: null, reachable: true, detail: null } }));
  await page.route(`**/api/flightdeck/runs/${RUN}`, (route) =>
    route.fulfill({ json: { run_id: RUN, sandboxes: [sandbox(false)] } }));
  await page.route(`**/api/flightdeck/sandboxes/${SANDBOX}/export`, (route) => {
    expect(route.request().postDataJSON()).toEqual({ flightdeck_run_id: FD_RUN });
    return route.fulfill({ status: 409, json: { detail: "Agent does not own run" } });
  });

  await page.goto(`/runs/${RUN}/flightdeck`);
  const send = page.getByRole("button", { name: "Send to Flightdeck" });
  await expect(send).toBeDisabled();
  await page.getByLabel("Flightdeck run ID").fill("run_123");
  await expect(page.getByText("A Flightdeck run ID looks like", { exact: false })).toBeVisible();
  await expect(send).toBeDisabled();
  await page.getByLabel("Flightdeck run ID").fill(FD_RUN);
  await send.click();
  await expect(page.getByRole("alert").filter({ hasText: "Agent does not own run" })).toBeVisible();
  await expect(page.getByText("Not sent")).toBeVisible();
});

test("standalone and unreachable states explain themselves", async ({ page }) => {
  let status: Record<string, unknown> = { enabled: false, mode: "disabled", url: null, web_url: null, reachable: false, detail: null };
  await page.route("**/api/flightdeck", (route) => route.fulfill({ json: status }));
  await page.route(`**/api/flightdeck/runs/${RUN}`, (route) =>
    route.fulfill({ json: { run_id: RUN, sandboxes: [sandbox(false, false)] } }));

  await page.goto(`/runs/${RUN}/flightdeck`);
  await expect(page.getByText("Flightdeck is not connected.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to Flightdeck" })).toHaveCount(0);

  status = { enabled: true, mode: "demo", url: "http://fd", web_url: null, reachable: false, detail: "connection refused" };
  await page.reload();
  await expect(page.getByText("is not reachable", { exact: false })).toBeVisible();
  await expect(page.getByText("still running", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to Flightdeck" })).toBeDisabled();
});
