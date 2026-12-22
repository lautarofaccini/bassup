import { expect, test } from "@playwright/test";

test("loads and is cross-origin isolated", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Bassup" })).toBeVisible();
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
});

test("works without internet after the first visit", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  // The database too: with it, the progress screen can be opened.
  await page
    .getByRole("button", { name: /^(Your progress|Tu progreso)$/ })
    .click({ timeout: 15_000 });
  await expect(page.getByText(/^(No practice this week|Todavía no practicaste)/)).toBeVisible();
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
});
