import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { go, practise, withoutMicrophone } from "./app.ts";
import { returning } from "./returning.ts";

/** With everything a screen can show, also what only a computer with Windows has. */
test.use({ locale: "es-AR", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140" });

/** The smallest phone, one on its side, a tablet and a computer. */
const SCREENS = [
  { width: 1366, height: 768 },
  { width: 768, height: 1024 },
  { width: 740, height: 360 },
  { width: 320, height: 568 },
];

/** Nobody has to scroll to the sides, aim at something tiny or guess what a button does. */
async function look(page: Page, name: string) {
  for (const screen of SCREENS) {
    await page.setViewportSize(screen);
    const found = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const boxes = [
        ...document.querySelectorAll("main button, main a, main select, main input, nav button"),
      ]
        .filter((each) => !each.closest(".scroll, .sheet"))
        .map((each) => ({ box: each.getBoundingClientRect(), text: each.outerHTML.slice(0, 80) }))
        .filter(({ box }) => box.width > 0);
      return {
        wider: document.documentElement.scrollWidth - width,
        outside: boxes.filter(({ box }) => box.right > width + 1).map(({ text }) => text),
        small: boxes
          .filter(({ box }) => Math.min(box.width, box.height) < 24)
          .map(({ text }) => text),
      };
    });
    const where = `${name} in ${screen.width}x${screen.height}`;
    expect.soft(found, where).toEqual({ wider: 0, outside: [], small: [] });
  }
  const { violations } = await new AxeBuilder({ page }).analyze();
  const texts = violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(" ")}`,
  );
  expect.soft(texts, name).toEqual([]);
}

test("every screen can be used with any size, a keyboard or a screen reader", async ({ page }) => {
  test.setTimeout(90_000);
  const press = (name: string | RegExp) => page.getByRole("button", { name, exact: true }).click();
  const heading = (name: string) =>
    expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".goals li").first()).toBeVisible();
  await look(page, "today");
  await press("15 min");
  await press("Empezar: 15 min");
  await heading("¿Qué practicás hoy?");
  await page.locator("button.open").first().click();
  await look(page, "what to practise today");
  await press("Volver");
  await go(page, "Camino");
  await look(page, "path");
  await press("Lo que sé");
  await heading("Notas del mástil");
  await look(page, "known");
  await press("Volver");
  await go(page, "Tocar");
  await heading("Improvisar");
  await look(page, "play");
  await go(page, "Mi equipo");
  await look(page, "gear");
  await press(/^Perfil/);
  await heading("Perfil");
  await look(page, "profile");
  await press("Volver");
  await press(/^Más opciones/);
  await heading("Más opciones");
  await look(page, "options");
  for (const name of ["Testeo", "Licencias"]) {
    await press(new RegExp(`^${name}`));
    await heading(name);
    await look(page, name);
    await press("Volver");
  }
  await press(/^Testeo/);
  for (const name of ["Técnica", "Preguntas"]) {
    await page.getByRole("button", { name: new RegExp(`^${name}\\s*\\d+/`) }).click();
    await heading(name);
    await look(page, `Testeo: ${name}`);
    await press("Volver");
  }
  await press("Volver");
  await press("Volver");
  await withoutMicrophone(page);
  await practise(page, "Mástil", "Notas al azar");
  await expect(page.locator(".neck")).toBeAttached();
  await look(page, "exercise");
});

test("the first screen too", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    locale: "es-AR",
    storageState: { cookies: [], origins: [] },
    ...(baseURL && { baseURL }),
  });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Empezar de cero" })).toBeVisible();
  await look(page, "welcome");
  await page.getByRole("button", { name: /^Guitarra/ }).click();
  await look(page, "welcome with a guitar");
  await context.close();
});

test("and the ones of the guitar", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({
    locale: "es-AR",
    storageState: returning(baseURL, false, "guitar"),
    ...(baseURL && { baseURL }),
  });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".goals li").first()).toBeVisible();
  await look(page, "today");
  await page.getByRole("button", { name: /^Cambiar de instrumento/ }).click();
  await look(page, "instruments");
  await page.keyboard.press("Escape");
  await go(page, "Camino");
  await look(page, "path");
  await go(page, "Tocar");
  await look(page, "play");
  await go(page, "Mi equipo");
  await look(page, "gear");
  await withoutMicrophone(page);
  await practise(page, "Acordes", "Acordes con cejilla");
  await expect(page.locator(".neck")).toBeAttached();
  await look(page, "chords");
  await context.close();
});

test("on a phone on its side, the practice starts without scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Empezar: 5 min" })).toBeInViewport({ ratio: 0.5 });
});
