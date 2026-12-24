import { expect, type Page, test } from "@playwright/test";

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

test("every exercise fits in the screen, without scrolling", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByLabel(/^(Practise without a|Practicar sin) micr/).check();
  await page.getByRole("button", { name: /^(Free mode|Modo libre)$/ }).click();
  const exercises = page.locator(".choice > button:not(.help)");
  const count = await exercises.count();
  expect(count).toBeGreaterThan(20);
  for (let i = 0; i < count; i++) {
    const name = await exercises.nth(i).textContent();
    await exercises.nth(i).click();
    const start = page.getByRole("button", { name: /^(Start|Empezar)$/ });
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
    await page.getByRole("button", { name: /^(Stop|Finish|End|Terminar)$/ }).click();
  }
});
