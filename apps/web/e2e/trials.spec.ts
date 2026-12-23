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
    const outside: string[] = [];
    page.on("request", (request) => {
      const own = new URL(baseURL ?? "http://localhost:4173").origin;
      if (!request.url().startsWith(own) && !/^(blob|data):/.test(request.url()))
        outside.push(request.url());
    });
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
    // What the player does never leaves the device.
    expect(outside).toEqual([]);
    return report;
  } finally {
    await browser.close();
  }
}

/** Any four corners: the fake camera has no neck. */
async function markNeck(page: Page) {
  const photo = await page.locator(".view svg").boundingBox();
  if (!photo) throw new Error("No photo");
  const corners: [number, number][] = [
    [0.9, 0.7],
    [0.9, 0.5],
    [0.3, 0.8],
    [0.3, 0.4],
  ];
  for (const [x, y] of corners) {
    await page.mouse.click(photo.x + x * photo.width, photo.y + y * photo.height);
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

test("the camera trial marks the neck and reports what it saw", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("camera.wav");
  // Frets 1 and 3 of the lowest string, over and over.
  const notes = Array.from({ length: 80 }, (_, i) => ({
    at: 9 + i,
    midi: i % 2 ? 31 : 29,
    length: 0.6,
  }));
  writeBass(wav, [...CALIBRATION, ...notes], 95);
  const { steps } = await run(wav, baseURL, "Cámara", async (page) => {
    await expect(page.getByText("la cuerda más grave cruza la cejuela")).toBeVisible({
      timeout: 60_000,
    });
    await markNeck(page);
    await page.getByRole("button", { name: "Sí, empezar" }).click();
    await expect(page.getByText("Traste 3 · anular")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("3 de 24")).toBeVisible({ timeout: 15_000 });
  });
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({ step: "positions", shown: "2/24", heard: 2 });
  expect(steps[0].notes[0]).toMatchObject({ string: 0, fret: 1, finger: 1, heard: true });
  expect(steps[0].notes[0].frames).toBeGreaterThan(0);
});

test("the camera is measured also when the bass is not heard", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("silent.wav");
  writeBass(wav, CALIBRATION, 100);
  const { steps } = await run(wav, baseURL, "Cámara", async (page) => {
    await page.getByRole("button", { name: "Foto en 5 segundos" }).click({ timeout: 60_000 });
    await expect(page.getByText("la cuerda más grave cruza la cejuela")).toBeVisible({
      timeout: 20_000,
    });
    await markNeck(page);
    await page.getByRole("button", { name: "Sí, empezar" }).click();
    await expect(page.getByText("2 de 24")).toBeVisible({ timeout: 20_000 });
  });
  expect(steps[0]).toMatchObject({ shown: "1/24", heard: 0, stringRight: "0/1" });
  expect(steps[0].notes[0]).toMatchObject({ string: 0, fret: 1, heard: false, seen: 0 });
  expect(steps[0].notes[0].frames).toBeGreaterThan(0);
});
