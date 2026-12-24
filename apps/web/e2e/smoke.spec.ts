import { expect, test } from "@playwright/test";

test("loads and is cross-origin isolated", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Bassup", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
});

test("works without internet after the first visit", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  // The database too: with it, what is known can be seen.
  await page.getByRole("button", { name: /^(Path|Camino)$/ }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: /^(What I know|Lo que sé)$/ }).click({ timeout: 15_000 });
  await expect(page.getByText(/^(No practice this week|Todavía no practicaste)/)).toBeVisible();
  expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
});

test("the installer is downloaded also after the first visit", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // The saved app must not answer in place of the server. Only the published site has the file.
  const asked = page.waitForResponse(/\/desktop\/Bassup-setup\.exe$/);
  await page.goto("/desktop/Bassup-setup.exe").catch(() => null);
  expect((await asked).fromServiceWorker()).toBe(false);
});
