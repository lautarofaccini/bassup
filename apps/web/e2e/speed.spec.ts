import { expect, type Page, test } from "@playwright/test";
import { go } from "./app.ts";
import { returning } from "./returning.ts";

/** How long the page is frozen after a press, in milliseconds. */
const LONGEST = 200;

test.use({ locale: "es-AR" });

/** Presses it and waits until the screen is painted. */
const timeOf = (page: Page, name: string) =>
  page.evaluate(async (label) => {
    const buttons = [...document.querySelectorAll("button")];
    const button = buttons.find((each) => (each.ariaLabel ?? each.textContent)?.startsWith(label));
    if (!button) throw new Error(`There is no ${label}`);
    const from = performance.now();
    button.click();
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    return Math.round(performance.now() - from);
  }, name);

for (const kind of ["bass", "guitar"] as const) {
  test.describe(kind, () => {
    test.use({ storageState: ({ baseURL }, use) => use(returning(baseURL, true, kind)) });

    test(`screens open at once with ${kind}`, async ({ page }) => {
      await page.goto("/");
      // Once every screen is loaded.
      await go(page, "Mi equipo");
      await go(page, "Hoy");
      await page.waitForLoadState("networkidle");
      const times: [string, number][] = [];
      const visit = [
        ...["Camino", "Tocar", "Mi equipo", "Hoy", "Empezar", "Volver", "Camino", "Hoy"],
        "Mi equipo",
        ...["Más opciones", "Testeo", "Volver", "Volver", "Perfil"],
      ];
      for (const name of visit) {
        times.push([name, await timeOf(page, name)]);
        await page.waitForTimeout(200);
      }
      console.info(times.map(([name, ms]) => `${name} ${ms}`).join(", "));
      expect(times.filter(([, ms]) => ms > LONGEST)).toEqual([]);
    });
  });
}
