import { expect, test } from "@playwright/test";
import { fits, go, withoutMicrophone } from "./app.ts";
import { returning } from "./returning.ts";

test.use({
  locale: "es-AR",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140",
  permissions: ["microphone", "camera"],
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
});

const DISCIPLINES = { bass: 10, guitar: 10 };

for (const kind of ["bass", "guitar"] as const) {
  test.describe(kind, () => {
    test.use({ storageState: ({ baseURL }, use) => use(returning(baseURL, false, kind)) });

    test("no screen has to be scrolled on a computer", async ({ page }) => {
      test.setTimeout(180_000);
      const press = (name: string | RegExp) =>
        page.getByRole("button", { name, exact: true }).first().click();
      const heading = (name: string) =>
        expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
      await page.goto("/");
      await expect(page.locator(".goals li").first()).toBeVisible();
      await fits(page, "today");
      await press("15 min");
      await press("Empezar: 15 min");
      await heading("¿Qué practicás hoy?");
      const filters = page.locator(".filters button");
      for (let i = 0; i <= DISCIPLINES[kind]; i++) {
        await filters.nth(i).click();
        await fits(page, `what to practise, list ${i + 1}`);
      }
      await press("Volver");
      await go(page, "Camino");
      await fits(page, "path");
      for (let i = 0; i < DISCIPLINES[kind]; i++) {
        const closed = page.locator(".disciplines > li").nth(i).locator(".closed");
        if (await closed.isVisible()) await closed.click();
        await fits(page, `path, discipline ${i + 1}`);
      }
      await press("Lo que sé");
      await heading("Notas del mástil");
      await fits(page, "known");
      await press("Volver");
      await go(page, "Tocar");
      await heading("Improvisar");
      await fits(page, "play");
      await go(page, "Mi equipo");
      await fits(page, "gear");
      await press(/^Perfil/);
      await heading("Perfil");
      await fits(page, "profile");
      await press("Volver");
      await press(/^Más opciones/);
      await heading("Más opciones");
      await fits(page, "options");
      await press(/^Testeo/);
      await heading("Testeo");
      await fits(page, "trials");
      for (const name of ["Técnica", "Preguntas"]) {
        await press(new RegExp(`^${name}\\s*\\d+/`));
        await heading(name);
        await fits(page, `trials: ${name}`);
        await press("Volver");
      }
      await press("Volver");
      await press("Volver");
      await page.getByRole("switch", { name: "Cámara" }).click();
      await fits(page, "gear with a camera");
      await press("Ver cámara");
      await heading("Cámara");
      await fits(page, "camera");
      await press("Volver");
      await page.getByRole("button", { name: "Afinador" }).first().click();
      await expect(page.locator(".tuner, .tuning-strings").first()).toBeVisible();
      await fits(page, "tuner");
      await press("Volver");

      // What is explained before each exercise that has it.
      await withoutMicrophone(page);
      await go(page, "Camino");
      for (let i = 0; i < DISCIPLINES[kind]; i++) {
        const closed = page.locator(".disciplines > li").nth(i).locator(".closed");
        if (await closed.isVisible()) await closed.click();
        await page.getByRole("button", { name: /^Practicar: / }).click();
        await page.locator(".teaching, .stage").first().waitFor();
        if (!(await page.locator(".teaching").isVisible())) {
          await press("Terminar");
        } else {
          await fits(page, `lesson of the discipline ${i + 1}`);
          await press("Volver");
        }
        await heading("Camino");
      }
    });
  });
}

test("the first screen neither", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    locale: "es-AR",
    storageState: { cookies: [], origins: [] },
    ...(baseURL && { baseURL }),
  });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Empezar de cero" })).toBeVisible();
  await fits(page, "welcome");
  await page.getByRole("button", { name: /^Guitarra/ }).click();
  await fits(page, "welcome with a guitar");
  await context.close();
});

test("the microphone and the camera are chosen in the gear", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    locale: "es-AR",
    permissions: ["microphone", "camera"],
    storageState: returning(baseURL, true),
    ...(baseURL && { baseURL }),
  });
  const page = await context.newPage();
  await page.goto("/");
  await go(page, "Mi equipo");
  const microphone = page.getByLabel("Elegir micrófono");
  await microphone.selectOption({ label: "Fake Audio Input 2" });
  await expect(page.getByLabel("Elegir cámara").locator("option")).not.toHaveCount(1);
  await page.reload();
  await go(page, "Mi equipo");
  await expect(microphone.locator("option:checked")).toHaveText("Fake Audio Input 2");
  await context.close();
});
