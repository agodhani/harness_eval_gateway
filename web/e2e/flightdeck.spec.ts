import { expect, test } from "@playwright/test";

/**
 * Product shell: Harness Eval and Flightdeck as two applications under one
 * bar. The Flightdeck health probe is failed on purpose so the tab runs on
 * its built-in demo data whether or not a Flightdeck server is up locally.
 */
test.describe("product shell", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/flightdeck-api/healthz", (route) => route.abort());
  });

  test("Harness Eval pages carry the product bar with Harness Eval active", async ({ page }) => {
    await page.goto("/dashboard");
    const bar = page.getByRole("navigation", { name: "Applications" });
    await expect(bar.getByRole("link", { name: "Harness Eval" })).toHaveAttribute("aria-current", "page");
    await expect(bar.getByRole("link", { name: "Flightdeck" })).not.toHaveAttribute("aria-current", "page");
    // the Harness Eval nav is still there, untouched
    await expect(page.locator(".site-header__nav").getByRole("link", { name: "Leaderboard" })).toBeVisible();
  });

  test("Flightdeck tab opens Tower on demo data and says so", async ({ page }) => {
    await page.goto("/dashboard");
    await page.getByRole("navigation", { name: "Applications" }).getByRole("link", { name: "Flightdeck" }).click();
    await expect(page).toHaveURL(/\/flightdeck\/tower$/);
    await expect(page.getByRole("heading", { level: 1, name: "Tower" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Demo data" })).toBeVisible();
    const bar = page.getByRole("navigation", { name: "Applications" });
    await expect(bar.getByRole("link", { name: "Flightdeck" })).toHaveAttribute("aria-current", "page");
    // Harness Eval's own header does not leak into the Flightdeck app
    await expect(page.locator(".site-header")).toHaveCount(0);
  });

  test("bare /flightdeck redirects into the app", async ({ page }) => {
    await page.goto("/flightdeck");
    await expect(page).toHaveURL(/\/flightdeck\/tower$/);
  });

  for (const [path, heading] of [
    ["ops", "Ops"],
    ["preflight", "Pre-flight"],
    ["me", "My agents"],
    ["me/digest", "Weekly digest"],
    ["runs", "Runs"],
    ["approvals", "Approvals"],
    ["arrivals", "Arrivals"],
    ["outcomes", "Outcomes"],
    ["outcomes/spend", "Spend"],
    ["repos/health", "Repo health"],
    ["efficiency", "Efficiency"],
    ["policy", "Policy"],
    ["ledger", "Ledger"],
    ["context", "Context"],
    ["repos/context", "Repo context"],
    ["settings", "Settings"],
  ] as const) {
    test(`Flightdeck page /${path} renders on a direct load`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`/flightdeck/${path}`);
      await expect(page.getByRole("heading", { level: 1, name: heading, exact: true })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test("Flightdeck sidebar navigates inside the app without leaving /flightdeck", async ({ page }) => {
    await page.goto("/flightdeck/tower");
    await page.locator(".sidebar").getByRole("link", { name: /Policy/ }).click();
    await expect(page).toHaveURL(/\/flightdeck\/policy$/);
    await expect(page.getByRole("heading", { level: 1, name: "Policy", exact: true })).toBeVisible();
  });

  test("Harness Eval tab returns from Flightdeck with its own styling intact", async ({ page }) => {
    await page.goto("/flightdeck/tower");
    await expect(page.getByRole("heading", { level: 1, name: "Tower" })).toBeVisible();
    await page.getByRole("navigation", { name: "Applications" }).getByRole("link", { name: "Harness Eval" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator(".site-header")).toBeVisible();
    // Flightdeck's stylesheet (Tailwind preflight + its --bg) must not follow
    const bg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
    expect(bg).toBe("#060708");
  });

  test("the proxy refuses cross-origin calls and path traversal", async ({ request }) => {
    const cross = await request.post("/flightdeck-api/api/v1/auth/demo-login", {
      headers: { origin: "http://evil.example" },
      data: {},
    });
    expect(cross.status()).toBe(403);
    const traversal = await request.get("/flightdeck-api/%2e%2e/secret");
    expect([400, 404]).toContain(traversal.status());
  });
});
