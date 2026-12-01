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
