import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { writeBass } from "./bass.ts";

/** Opens the app with a recording as microphone. */
async function open(wav: string, baseURL: string | undefined, run: (page: Page) => Promise<void>) {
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

test("the amp test hears the first positions", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("amp.wav");
  // E string: open, 3, 5, 7 and 12. One every 2.6 s, after the silence.
  const notes = [28, 31, 33, 35, 40].map((midi, i) => ({ at: 4 + 2.6 * i, midi }));
  writeBass(wav, notes, 40);
  await open(wav, baseURL, async (page) => {
    await page.getByRole("button", { name: "Prueba con ampli" }).click();
    await expect(page.getByRole("heading", { name: "Al aire" })).toBeVisible();
    await expect(page.getByText("6 de 20")).toBeVisible({ timeout: 25_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText("Detecté bien 5 de 5")).toBeVisible();
    const result = JSON.parse((await page.locator("pre").textContent()) ?? "");
    expect(result).toMatchObject({ right: "5/5", extra: 0, tuning: "bass-4-e" });
    for (const step of result.steps) expect(step.heard.confirmMs).toBeLessThan(90);
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Bajar grabación" }).click();
    expect((await download).suggestedFilename()).toBe("bassup-bass-4-e.wav");
  });
});

test("practice accepts the right note and corrects the wrong ones", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("scale.wav");
  // Every natural note from E1 to G2.
  const naturals = [28, 29, 31, 33, 35, 36, 38, 40, 41, 43];
  const notes = naturals.map((midi, i) => ({ at: 4 + i, midi }));
  writeBass(wav, notes, 14);
  await open(wav, baseURL, async (page) => {
    await page.getByRole("button", { name: "Empezar" }).click();
    await expect(page.getByText("¡Bien!")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/Tocaste [A-G] \(/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByRole("heading", { name: /\d+ de \d+ a la primera/ })).toBeVisible();
  });
});

test("practice shows the answer and then waits when nobody plays", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("silence.wav");
  writeBass(wav, [], 10);
  await open(wav, baseURL, async (page) => {
    await page.getByRole("button", { name: "Empezar" }).click();
    await expect(page.getByText("Está acá. Tocala para seguir.")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("img", { name: /Traste|Al aire/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "En pausa" })).toBeVisible({ timeout: 60_000 });
  });
});

test("remembers the settings", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ locale: "en-US", ...(baseURL && { baseURL }) });
  await page.goto("/");
  await page.getByLabel("Tuning").selectOption("bass-4-c-drop-bb");
  await page.getByLabel("Language").selectOption("es");
  await page.reload();
  await expect(page.getByLabel("Afinación")).toHaveValue("bass-4-c-drop-bb");
  await page.close();
});
