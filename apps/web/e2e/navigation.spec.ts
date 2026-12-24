import { expect, type Page, test } from "@playwright/test";
import { go, practise, withoutMicrophone } from "./app.ts";

test.use({ locale: "es-AR" });

/** Starts an exercise without a microphone. */
async function follow(page: Page) {
  await page.goto("/");
  await withoutMicrophone(page);
  await practise(page, "Mástil", "Notas al azar");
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
  await expect(heading("Camino")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Sin racha" })).toBeVisible();
  await go(page, "Mi equipo");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Sin racha" })).toBeVisible();
});

test("a tap anywhere pauses and goes on", async ({ page }) => {
  await follow(page);
  const pause = page.getByRole("button", { name: "Pausa" });
  await expect(pause).toBeVisible();
  await page.locator(".prompt").click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole("button", { name: "Seguir" })).toBeVisible();
  await page.locator(".panel").click();
  await expect(pause).toBeVisible();
});
