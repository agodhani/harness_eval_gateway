import { expect, test } from "@playwright/test";

test("connect, select, and disconnect a Bedrock model catalog", async ({ page }) => {
  const model = { id: "bedrock/amazon.nova-lite-v1:0", name: "Nova Lite" };
  let region: string | null = null;

  await page.route("**/api/bedrock", async (route) => {
    if (route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      expect(body.region).toBe("us-east-1");
      expect(body.secret_access_key).toBe("test-not-a-secret");
      region = body.region;
      return route.fulfill({ json: [model] });
    }
    if (route.request().method() === "DELETE") {
      region = null;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { enabled: true, region } });
  });
  await page.route("**/api/bedrock/test", (route) => route.fulfill({ json: [model] }));
  await page.route("**/api/models**", (route) => {
    const provider = new URL(route.request().url()).searchParams.get("provider") ?? "ollama";
    return route.fulfill({
      json: { models: provider === "bedrock" && region ? [model] : [], provider, pull_supported: false },
    });
  });

  await page.goto("/bedrock");
  await page.getByLabel("AWS region").fill("us-east-1");
  await page.getByLabel("Access key ID").fill("test-access-key");
  await page.getByLabel("Secret access key").fill("test-not-a-secret");
  await page.getByRole("button", { name: "Test credentials" }).click();
  await expect(page.getByText("Credentials were not saved.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Save connection" }).click();
  await expect(page.getByText("Connected · us-east-1")).toBeVisible();
  await expect(page.getByText(model.id, { exact: true })).toBeVisible();
  await expect(page.getByLabel("Secret access key")).toHaveValue("");

  await page.getByRole("link", { name: "New run →" }).click();
  await page.getByLabel("participant 1 provider").selectOption("bedrock");
  await page.locator("#model_name").fill("nova");
  await page.getByRole("option", { name: model.id, exact: true }).click();
  await expect(page.locator("#model_name")).toHaveValue(model.id);

  await page.goto("/bedrock");
  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Bedrock connection removed.")).toBeVisible();
  await expect(page.getByText(model.id, { exact: true })).toHaveCount(0);
});

for (const pinned of [false, true]) {
  test(`suite launch checks the adapters used by ${pinned ? "pinned" : "unpinned"} tasks`, async ({ page }) => {
    const model = "bedrock/amazon.nova-lite-v1:0";
    await page.route("**/api/suites/bedrock-suite", (route) => route.fulfill({
      json: {
        slug: "bedrock-suite", title: "Bedrock suite", version: 1,
        task_count: 1, checks_count: 0, recent_runs: [],
        tasks: [{ id: "task", index: 0, adapter: pinned ? "prompt" : null, checks: [] }],
      },
    }));
    await page.route("**/api/harnesses", (route) => route.fulfill({
      json: [
        { name: "codex", llm_protocol: "openai-responses" },
        { name: "prompt", llm_protocol: "openai-chat-completions" },
      ],
    }));
    await page.route("**/api/models?provider=bedrock", (route) => route.fulfill({
      json: { models: [{ id: model }], provider: "bedrock", pull_supported: false },
    }));

    await page.goto("/suites/bedrock-suite");
    const modelInput = page.getByLabel("Participant model");
    const codex = page.getByRole("button", { name: "codex", exact: true });
    const prompt = page.getByRole("button", { name: "prompt", exact: true });
    if (pinned) {
      await expect(prompt).toHaveClass(/is-active/);
      await codex.click();
    } else {
      await expect(codex).toHaveClass(/is-active/);
      await expect(modelInput).not.toHaveAttribute("list");
      await modelInput.fill(model);
      await expect(page.getByRole("button", { name: "Run suite" })).toBeDisabled();
      await expect(page.getByText("Bedrock requires a Chat Completions adapter.")).toBeVisible();
      await prompt.click();
      await codex.click();
    }
    await modelInput.fill(model);
    await expect(modelInput).toHaveAttribute("list", "suite-bedrock-models");
    await expect(page.locator(`#suite-bedrock-models option[value="${model}"]`)).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Run suite" })).toBeEnabled();
  });
}
