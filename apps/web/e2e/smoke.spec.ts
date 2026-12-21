import { expect, test } from "@playwright/test";

test("loads and is cross-origin isolated", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Bassup" })).toBeVisible();
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
});
