import { expect, type Page, test } from "@playwright/test";
import { go, withoutMicrophone } from "./app.ts";
import { returning } from "./returning.ts";

test.use({ locale: "es-AR" });

/** A notebook, one with a big zoom, a big screen and a phone in both positions. */
const SCREENS = [
  { width: 1366, height: 650 },
  { width: 1024, height: 480 },
  { width: 1920, height: 960 },
  { width: 844, height: 330 },
  { width: 390, height: 700 },
];

/** What does not fit in the screen, in pixels, and how tall the neck is. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const over = (each: Element) =>
      Math.max(each.scrollHeight - each.clientHeight, each.scrollWidth - each.clientWidth);
    const prompt = document.querySelector(".prompt") as Element;
    const buttons = [...document.querySelectorAll("header button")];
    const right = Math.max(...buttons.map((each) => each.getBoundingClientRect().right));
    return {
      outside: Math.max(over(prompt), over(document.documentElement), right - innerWidth),
      neck: document.querySelector(".neck")?.getBoundingClientRect().height ?? 0,
    };
  });

for (const [instrument, count] of [
  ["bass", 10],
  ["guitar", 11],
] as const) {
  test.describe(instrument, () => {
    test.use({
      storageState: ({ baseURL }, use) => use(returning(baseURL, false, instrument)),
    });
    test("every exercise fits in the screen, without scrolling", ({ page }) =>
      visitAll(page, count));
  });
}

async function visitAll(page: Page, disciplinesOf: number) {
  test.setTimeout(120_000);
  await page.goto("/");
  await withoutMicrophone(page);
  await go(page, "Camino");
  const names: (string | null)[] = [];
  const disciplines = await page.locator(".disciplines > li").count();
  for (let i = 0; i < disciplines; i++) {
    await page.setViewportSize({ width: 1366, height: 768 });
    const closed = page.locator(".disciplines > li").nth(i).locator(".closed");
    if (await closed.isVisible()) await closed.click();
    names.push(...(await page.locator(".chosen-step > p").allTextContents()));
    const steps = page.locator(".opened .track button");
    const count = await steps.count();
    for (let step = 0; step < count; step++) await visit(page, step);
  }
  expect(names).toHaveLength(disciplinesOf);
}

/** Opens a step of the discipline that is open, and measures it in every screen. */
async function visit(page: Page, step: number) {
  await page.locator(".opened .track button").nth(step).click();
  const name = await page.locator(".chosen-step > p").textContent();
  await page.getByRole("button", { name: /^Practicar:/ }).click();
  const start = page.getByRole("button", { name: "Empezar" });
  await expect(start.or(page.locator(".neck")).first()).toBeAttached();
  if (await start.isVisible()) await start.click();
  await expect(page.locator(".neck")).toBeAttached();
  for (const screen of SCREENS) {
    await page.setViewportSize(screen);
    const { outside, neck } = await measure(page);
    const where = `${name} in ${screen.width}x${screen.height}`;
    expect.soft(outside, where).toBeLessThanOrEqual(1);
    expect.soft(neck, where).toBeGreaterThan(55);
  }
  await page.getByRole("button", { name: "Terminar" }).click();
  await page.setViewportSize({ width: 1366, height: 768 });
}
