import { type Browser, chromium, expect, type Page } from "@playwright/test";
import { saveInDownloads, withoutCamera } from "./bass.ts";

/** Opens the app with a recording as microphone. */
export async function openWith(
  wav: string,
  baseURL: string | undefined,
  run: (page: Page) => Promise<void>,
  camera = false,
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
    const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
    // Always asks the first questions, C and D on the E string: both are played.
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await saveInDownloads(page);
    if (!camera) await withoutCamera(page);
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
