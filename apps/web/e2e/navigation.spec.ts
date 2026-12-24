import { expect, type Page, test } from "@playwright/test";

test.use({ locale: "es-AR" });

/** Starts an exercise without a microphone. */
async function follow(page: Page) {
  await page.goto("/");
  await page.getByLabel("Practicar sin micrófono").check();
  await page.getByRole("button", { name: "Modo libre" }).click();
  await page.getByRole("button", { name: "Notas al azar", exact: true }).click();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.locator(".neck")).toBeAttached();
}

test("the back button goes to the screen before, and does not lose a practice", async ({
  page,
}) => {
  const heading = (name: string) => page.getByRole("heading", { name, exact: true });
  await follow(page);
  await page.goBack();
  await expect(page.getByText("Volvé otra vez para salir")).toBeVisible();
  await expect(page.locator(".neck")).toBeAttached();
  // It forgets after a while, and it takes two again.
  await expect(page.getByText("Volvé otra vez para salir")).toBeHidden();
  await page.goBack();
  await expect(page.getByText("Volvé otra vez para salir")).toBeVisible();
  await page.goBack();
  await expect(heading("Modo libre")).toBeVisible();
  await page.goBack();
  await expect(heading("Bassup")).toBeVisible();
  await page.getByRole("button", { name: "Ajustes" }).click();
  await page.goBack();
  await expect(heading("Bassup")).toBeVisible();
});

test("a tap anywhere pauses and goes on", async ({ page }) => {
  await follow(page);
  const pause = page.getByRole("button", { name: "Pausa" });
  await expect(pause).toBeVisible();
  await page.locator(".prompt").click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole("button", { name: "Seguir" })).toBeVisible();
  await page.locator("h1").click();
  await expect(pause).toBeVisible();
});
