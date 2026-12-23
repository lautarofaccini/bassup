import { chromium, expect, type Page, test } from "@playwright/test";
import { CALIBRATION, writeBass } from "./bass.ts";

/** Runs a trial with a recording as microphone, up to what `until` waits for. */
async function run(
  wav: string,
  baseURL: string | undefined,
  name: string,
  until: (page: Page) => Promise<void>,
) {
  const browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  try {
    const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
    await page.goto("/");
    await page.getByRole("button", { name: "Modo testeo" }).click();
    await page.getByRole("button", { name }).click();
    await until(page);
    await page.getByRole("button", { name: "Terminar" }).click();
    await page.getByLabel("¿Qué notaste?").fill("todo bien");
    const report = JSON.parse((await page.locator("pre").textContent()) ?? "");
    expect(report).toMatchObject({ platform: "web", complete: false, comment: "todo bien" });
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Bajar grabación" }).click();
    expect((await download).suggestedFilename()).toBe(`bassup-${report.test}-web-bass-4-e.wav`);
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Tu progreso" }).click();
    // A trial is not practice.
    await expect(page.getByText(/bpm/)).toBeHidden();
    return report;
  } finally {
    await browser.close();
  }
}

const beats = (from: number, midi: number) =>
  Array.from({ length: 40 }, (_, i) => ({ at: from + i, midi, length: 0.6 }));

test("a trial listens for a while and reports every note", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("play.wav");
  writeBass(wav, [...CALIBRATION, ...beats(9, 28)], 60);
  const { steps } = await run(wav, baseURL, "Hammer-on", async (page) => {
    await expect(page.getByText("dejala sonar")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("apagala enseguida")).toBeVisible({ timeout: 25_000 });
  });
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({ step: "ring", expected: 1 });
  expect(steps[0].heard).toBeGreaterThan(7);
  expect(Math.round(steps[0].notes[0][1])).toBe(28);
});

test("a trial measures series without changing the progress", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("series.wav");
  writeBass(wav, [...CALIBRATION, ...beats(9.1, 36)], 60);
  const { steps } = await run(wav, baseURL, "Silencios", async (page) => {
    await expect(page.getByText("60 bpm")).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText("5 de 5 notas")).toBeVisible({ timeout: 25_000 });
  });
  expect(steps[0]).toMatchObject({ step: "muted", runs: [{ right: "5/5", extra: 2 }] });
});
