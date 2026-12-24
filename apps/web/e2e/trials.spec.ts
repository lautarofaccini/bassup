import { writeFileSync } from "node:fs";
import { chromium, expect, type Page, test } from "@playwright/test";
import { drawNeck } from "../../../packages/vision/test/draw-neck.ts";
import { CALIBRATION, saveInDownloads, writeBass } from "./bass.ts";

/** Runs a trial with a recording as microphone, up to what `until` waits for. */
async function run(
  wav: string,
  baseURL: string | undefined,
  name: string,
  until: (page: Page) => Promise<void>,
  { camera, part }: { camera?: string; part?: string } = {},
) {
  const browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav}`,
      "--autoplay-policy=no-user-gesture-required",
      ...(camera ? [`--use-file-for-fake-video-capture=${camera}`] : []),
    ],
  });
  try {
    const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
    await saveInDownloads(page);
    const outside: string[] = [];
    page.on("request", (request) => {
      const own = new URL(baseURL ?? "http://localhost:4173").origin;
      if (!request.url().startsWith(own) && !/^(blob|data):/.test(request.url()))
        outside.push(request.url());
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Modo testeo" }).click();
    if (part) {
      const trial = page.locator(".actions", { has: page.getByRole("button", { name }) });
      await trial.getByText("Hacer una sola parte").click();
      await trial.getByRole("button", { name: part, exact: true }).click();
    } else await page.getByRole("button", { name }).click();
    await until(page);
    await page.getByRole("button", { name: "Terminar" }).click();
    await page.getByLabel("¿Qué notaste?").fill("todo bien");
    const report = JSON.parse((await page.locator("pre").textContent()) ?? "");
    expect(report).toMatchObject({ platform: "web", complete: false, comment: "todo bien" });
    // The browser can announce the files in any order.
    const download = page.waitForEvent("download", (each) =>
      each.suggestedFilename().endsWith(".txt"),
    );
    await page.getByRole("button", { name: "Guardar todo" }).click();
    expect((await download).suggestedFilename()).toMatch(
      new RegExp(`^bassup-${report.test}-web-bass-4-e-[\\d-]+\\.txt$`),
    );
    await expect(page.getByText("Guardado en las descargas")).toBeVisible();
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

/** A still picture of a neck, as a camera. */
function writeNeck(path: string) {
  const { width, height, data } = drawNeck(
    {
      nutLow: { x: 0.91, y: 0.455 },
      nutHigh: { x: 0.927, y: 0.518 },
      twelveLow: { x: 0.474, y: 0.735 },
      twelveHigh: { x: 0.495, y: 0.83 },
    },
    4,
  );
  const frame = [Buffer.from("FRAME\n"), data, Buffer.alloc((width * height) / 2, 128)];
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420\n`);
  writeFileSync(path, Buffer.concat([header, ...frame, ...frame]));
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
  const { steps } = await run(wav, baseURL, "Hammer-on, pull-off", async (page) => {
    await expect(page.getByText("dejala sonar")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Así suena")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("¡Tocá ahora!")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("apagala enseguida")).toBeVisible({ timeout: 25_000 });
  });
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({ step: "ring", expected: 1 });
  expect(steps[0].heard).toBeGreaterThan(7);
  expect(Math.round(steps[0].notes[0][1])).toBe(28);
});

test("a part can be done alone, tells a wrong note and pauses", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("wrong.wav");
  // The next string: D instead of E.
  writeBass(wav, [...CALIBRATION, ...beats(9, 38), ...beats(49, 38)], 90);
  const { steps, pauses } = await run(
    wav,
    baseURL,
    "Hammer-on, pull-off",
    async (page) => {
      const wrong = page.getByText("Tocaste D (Re). Va E (Mi).");
      await expect(wrong).toBeVisible({ timeout: 40_000 });
      await page.locator("body").click({ position: { x: 5, y: 300 } });
      await page.keyboard.press("Space");
      await expect(page.getByText("En pausa")).toBeVisible();
      // Any note goes on with the same part.
      await expect(page.getByText("Lo que viene")).toBeVisible({ timeout: 10_000 });
      await expect(wrong).toBeVisible({ timeout: 40_000 });
    },
    { part: "Apagar" },
  );
  expect(steps).toEqual([]);
  expect(pauses).toHaveLength(1);
});

/** Hammer-ons from fret 5 to 7 of the highest string. */
const hammers = (from: number) =>
  Array.from({ length: 30 }, (_, i) => ({ at: from + 1.5 * i, midi: 48, hammer: 50, length: 1.2 }));

test("a trial tells the technique that it recognized", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("hammer.wav");
  writeBass(wav, [...CALIBRATION, ...hammers(9)], 60);
  const { steps } = await run(
    wav,
    baseURL,
    "Hammer-on, pull-off",
    (page) => expect(page.getByText(/Hammer-on ×\d/)).toBeVisible({ timeout: 60_000 }),
    { part: "Hammer-on" },
  );
  const names = steps[0].techniques.map(([name]: string[]) => name);
  expect(names.length).toBeGreaterThan(3);
  // A busy computer may lose some sound, and that cut looks like something else.
  expect(names.filter((name: string) => name !== "hammer").length).toBeLessThan(2);
});

test("the orders from the bass can be tried", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("orders.wav");
  // Three quick plucks of the lowest open string, again and again.
  const orders = Array.from({ length: 90 }, (_, i) => ({
    at: 9 + 2 * Math.floor(i / 3) + 0.25 * (i % 3),
    midi: 28,
    length: 0.24,
  }));
  writeBass(wav, [...CALIBRATION, ...orders], 70);
  const { steps } = await run(
    wav,
    baseURL,
    "Manos libres",
    (page) => expect(page.getByText(/^Pausa ×\d/)).toBeVisible({ timeout: 60_000 }),
    { part: "Pausa" },
  );
  expect(steps[0].orders.length).toBeGreaterThan(2);
});

test("a trial films the techniques", async ({ baseURL }, info) => {
  test.setTimeout(150_000);
  const wav = info.outputPath("filmed.wav");
  const neck = info.outputPath("neck.y4m");
  writeBass(wav, [...CALIBRATION, ...hammers(9)], 60);
  writeNeck(neck);
  const { steps } = await run(
    wav,
    baseURL,
    "Cámara: hammer-on",
    (page) => expect(page.getByText(/Hammer-on ×\d/)).toBeVisible({ timeout: 120_000 }),
    { camera: neck, part: "Hammer-on" },
  );
  expect(steps.map(({ step }: { step: string }) => step)).toEqual(["hammer-on", "neck"]);
  expect(steps[1].neck).toBe("found");
  // Nobody plays in front of this camera: the sound decides.
  expect(steps[0].withHand).toMatch(/^0\/[1-9]/);
  const [name, , from, to, heard, seen] = steps[0].techniques[0];
  expect([name, heard, seen]).toEqual(["hammer", "hammer", null]);
  // A busy computer may lose some sound, and the pitch is less exact.
  expect(Math.abs(from - 48)).toBeLessThan(1.1);
  expect(Math.abs(to - 50)).toBeLessThan(1.1);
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
  const { steps } = await run(wav, baseURL, "Cámara: cuerda", async (page) => {
    await page.getByRole("button", { name: "Marcar el mástil" }).click({ timeout: 60_000 });
    await expect(page.getByText("la cuerda más grave cruza la cejuela")).toBeVisible({
      timeout: 60_000,
    });
    await markNeck(page);
    await page.getByRole("button", { name: "Sí, empezar" }).click();
    // The first two last about a second. A slow computer may not see them.
    await expect(page.getByText(/^[3-9] de 24$/)).toBeVisible({ timeout: 30_000 });
  });
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({
    step: "positions",
    shown: expect.stringMatching(/^[2-9]\/24$/),
    heard: 2,
    neck: "marked",
  });
  expect(steps[0].notes[0]).toMatchObject({ string: 0, fret: 1, finger: 1, heard: true });
  expect(steps[0].notes[0].frames).toBeGreaterThan(0);
});

test("the camera is measured also when the bass is not heard", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("silent.wav");
  writeBass(wav, CALIBRATION, 100);
  const { steps } = await run(wav, baseURL, "Cámara: cuerda", async (page) => {
    await page.getByRole("button", { name: "Marcar el mástil" }).click({ timeout: 60_000 });
    await page.getByRole("button", { name: "Foto en 5 segundos" }).click();
    await expect(page.getByText("la cuerda más grave cruza la cejuela")).toBeVisible({
      timeout: 20_000,
    });
    await markNeck(page);
    await page.getByRole("button", { name: "Sí, empezar" }).click();
    await expect(page.getByText("2 de 24")).toBeVisible({ timeout: 20_000 });
  });
  expect(steps[0]).toMatchObject({ shown: expect.stringMatching(/^[12]\/24$/), heard: 0 });
  expect(steps[0].notes[0]).toMatchObject({ string: 0, fret: 1, heard: false, seen: 0 });
  expect(steps[0].notes[0].frames).toBeGreaterThan(0);
});

test("the camera finds the neck by itself and starts", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("silent.wav");
  const neck = info.outputPath("neck.y4m");
  writeBass(wav, CALIBRATION, 100);
  writeNeck(neck);
  const { steps } = await run(
    wav,
    baseURL,
    "Cámara: cuerda",
    (page) => expect(page.getByText("2 de 24")).toBeVisible({ timeout: 90_000 }),
    { camera: neck },
  );
  expect(steps[0]).toMatchObject({ shown: expect.stringMatching(/^[12]\/24$/), neck: "found" });
  const [nutLow, , , twelveHigh] = steps[0].notes[0].neck;
  expect(nutLow[0]).toBeCloseTo(0.91, 1);
  expect(twelveHigh[1]).toBeCloseTo(0.83, 1);
});
