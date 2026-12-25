import { type Browser, chromium, expect, type Page } from "@playwright/test";
import { saveInDownloads } from "./bass.ts";
import { returning } from "./returning.ts";

export type Place = "Hoy" | "Camino" | "Tocar" | "Mi equipo";

export const go = (page: Page, place: Place) =>
  page.getByRole("button", { name: place, exact: true }).click();

/** Chooses an exercise of a discipline, without starting it. */
export async function choose(page: Page, discipline: string, name: string) {
  await go(page, "Camino");
  const closed = page.locator(".closed", { hasText: discipline });
  if (await closed.isVisible()) await closed.click();
  await page
    .locator(".opened")
    .getByRole("button", { name: `${name}: ` })
    .first()
    .click();
  await expect(page.locator(".chosen-step")).toContainText(name);
}

/** Starts an exercise that has no end. */
export async function practise(page: Page, discipline: string, name: string) {
  await choose(page, discipline, name);
  await page.getByRole("button", { name: `Practicar: ${name}`, exact: true }).click();
  // The first time, its concept is explained.
  await page.locator(".teaching, .stage").first().waitFor();
  const start = page.getByRole("button", { name: "Empezar" });
  if (await start.isVisible()) await start.click();
}

/** Turns the microphone off in the gear. */
export async function withoutMicrophone(page: Page) {
  await go(page, "Mi equipo");
  await page.getByRole("button", { name: "Micrófono", exact: true }).click();
  await go(page, "Hoy");
}

/** Opens the app with a recording as microphone. */
export async function openWith(
  wav: string,
  baseURL: string | undefined,
  run: (page: Page) => Promise<void>,
  camera = false,
  instrument: "bass" | "guitar" = "bass",
) {
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        `--use-file-for-fake-audio-capture=${wav}`,
        "--autoplay-policy=no-user-gesture-required",
      ],
    });
    const page = await browser.newPage({
      locale: "es-AR",
      storageState: returning(baseURL, camera, instrument),
      ...(baseURL && { baseURL }),
    });
    // Always asks the first questions, C and D on the E string: both are played.
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await saveInDownloads(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/");
    await run(page);
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
  }
}

/** Usual windows of a computer, with the bars of the browser and of the system. */
const WINDOWS = [
  { width: 1279, height: 650 },
  { width: 1366, height: 650 },
  { width: 1536, height: 730 },
  { width: 1920, height: 960 },
  { width: 1024, height: 600 },
];

/** Nobody has to scroll on a computer: neither the page nor a part of it. */
export async function fits(page: Page, name: string) {
  const before = page.viewportSize();
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    const hidden = () =>
      page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("main, main *")].flatMap((each) => {
          const { overflowY } = getComputedStyle(each);
          const isPage = each === document.documentElement;
          if (!isPage && overflowY !== "auto" && overflowY !== "scroll") return [];
          const more = each.scrollHeight - each.clientHeight;
          return more > 1
            ? [`${isPage ? "page" : each.className || each.tagName}: ${more} px`]
            : [];
        }),
      );
    await expect
      .soft(
        async () => expect(await hidden()).toEqual([]),
        `${name} in ${size.width}x${size.height}`,
      )
      .toPass({ timeout: 3000 });
  }
  if (before) await page.setViewportSize(before);
}
