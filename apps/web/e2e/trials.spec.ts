import { readFileSync, writeFileSync } from "node:fs";
import { chromium, expect, type Page, test } from "@playwright/test";
import { drawNeck } from "../../../packages/vision/test/draw-neck.ts";
import { go } from "./app.ts";
import { CALIBRATION, saveInDownloads, writeBass } from "./bass.ts";
import { returning } from "./returning.ts";

/** Opens the test mode with a recording as microphone, and maybe a picture as camera. */
async function openTests(
  wav: string,
  baseURL: string | undefined,
  run: (page: Page) => Promise<void>,
  camera?: string,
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
    const page = await browser.newPage({
      locale: "es-AR",
      storageState: returning(baseURL),
      ...(baseURL && { baseURL }),
    });
    await saveInDownloads(page);
    await page
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write", "microphone", "camera"]);
    // The first question of each exercise is always the same.
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const outside: string[] = [];
    page.on("request", (request) => {
      const own = new URL(baseURL ?? "http://localhost:4173").origin;
      if (!request.url().startsWith(own) && !/^(blob|data):/.test(request.url()))
        outside.push(request.url());
    });
    await page.goto("/");
    await go(page, "Mi equipo");
    await page.getByRole("button", { name: "Más opciones" }).click();
    await page.getByRole("button", { name: "Testeo" }).click();
    if (!camera) await page.getByLabel("Filmar con la cámara").uncheck();
    await run(page);
    // What the player does never leaves the device.
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
}

/** The names of the files inside a ZIP, and the text of one of them. */
function readZip(path: string) {
  const bytes = readFileSync(path);
  const files = new Map<string, Buffer>();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const [size, title] = [bytes.readUInt32LE(at + 18), bytes.readUInt16LE(at + 26)];
    const start = at + 30 + title;
    files.set(bytes.toString("utf8", at + 30, start), bytes.subarray(start, start + size));
    at = start + size;
  }
  return files;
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

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name }).first().click();

test("an exercise is played slow, fast and wrong, and every pass is kept", async ({
  baseURL,
}, info) => {
  test.setTimeout(240_000);
  const wav = info.outputPath("pulse.wav");
  // One C per second: right for the slow one, and half of the notes of the fast one.
  const notes = Array.from({ length: 170 }, (_, i) => ({ at: 9.1 + i, midi: 36, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, ...notes], 180);
  await openTests(wav, baseURL, async (page) => {
    await press(page, /^Tempo y ritmo/);
    await press(page, "Empezar: Pulso en una nota");
    const next = (text: RegExp) => expect(page.getByText(text)).toBeVisible({ timeout: 60_000 });
    await next(/^Lento · 60 bpm$/i);
    await next(/^Rápido · 120 bpm$/i);
    await next(/cambiá tres notas/);
    // It goes back by itself when there is nothing left.
    const row = page.locator(".tested li", { hasText: "Pulso en una nota" });
    await expect(row).toContainText(/Lento: 8\/8.*Rápido: \d\/8.*Con errores: (no )?notó/, {
      timeout: 60_000,
    });

    // Each pass with its sound. The fast one was asked twice.
    await row.getByRole("button", { name: /^Pulso en una nota/ }).click();
    await expect(page.locator(".tested li")).toHaveCount(4);
    await expect(page.getByText("segunda pasada")).toBeVisible();
    const sound = page.getByLabel("Escuchar lo que tocaste");
    await expect
      .poll(() => sound.evaluate((each: HTMLAudioElement) => each.duration))
      .toBeGreaterThan(8);
    await page.getByLabel("La app se equivocó").check();
    await press(page, "Volver");
    await expect(page.getByRole("button", { name: /^Probar lo que falta/ })).toBeVisible();
    await press(page, "Volver");
    await expect(page.getByRole("button", { name: /^Tempo y ritmo\s*1\/7/ })).toBeVisible();

    await press(page, /^Preguntas/);
    await page
      .getByRole("group", { name: /afinador/ })
      .getByRole("button", { name: "Sí" })
      .click();
    await page.getByLabel("¿Qué notaste?").fill("todo bien");
    await press(page, "Volver");
    await press(page, "Copiar resultado");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const [head, ...lines] = copied.split("\n").map((line) => JSON.parse(line));
    expect(head).toMatchObject({
      platform: "web",
      tuning: "bass-4-e",
      comment: "todo bien",
      answers: { tuner: true },
    });
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatchObject({ pace: "slow", bpm: 60, result: "8/8", appWasWrong: true });

    const saving = page.waitForEvent("download", (each) =>
      each.suggestedFilename().endsWith("-tempo.zip"),
    );
    await press(page, "Guardar todo");
    const files = readZip(await (await saving).path());
    expect([...files.keys()]).toEqual([
      "tempo-pulse-slow-1.wav",
      "tempo-pulse-fast-1.wav",
      "tempo-pulse-fast-2.wav",
      "tempo-pulse-wrong-1.wav",
      "results.json",
    ]);
    const { passes } = JSON.parse(String(files.get("results.json")));
    expect(passes[0].detail.asked).toHaveLength(8);
    expect(passes[0].detail.live.length).toBeGreaterThan(7);

    // It is kept, and it is not practice.
    await page.reload();
    await go(page, "Camino");
    await press(page, "Lo que sé");
    await expect(page.getByText(/bpm/)).toBeHidden();
    await press(page, "Volver");
    await go(page, "Mi equipo");
    await press(page, "Más opciones");
    await press(page, "Testeo");
    await press(page, /^Borrar resultados/);
    await press(page, "Borrar para siempre");
    await expect(page.getByRole("button", { name: /^Tempo y ritmo\s*0\/7/ })).toBeVisible();
  });
});

test("questions, techniques and improvising are tested too", async ({ baseURL }, info) => {
  test.setTimeout(320_000);
  const wav = info.outputPath("mixed.wav");
  // Every note, one after the other: sooner or later, the one that is asked.
  const notes = Array.from({ length: 170 }, (_, i) => ({
    at: 9 + i,
    midi: 28 + (i % 12),
    length: 0.6,
  }));
  writeBass(wav, [...CALIBRATION, ...notes], 180);
  await openTests(wav, baseURL, async (page) => {
    await press(page, /^Mástil/);
    await press(page, "Empezar: Notas al azar");
    await expect(page.getByText("Despacio, nota por nota.")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Lo más rápido que puedas.")).toBeVisible({ timeout: 150_000 });
    await press(page, "Terminar");
    await expect(page.locator(".tested li", { hasText: "Notas al azar" }).first()).toContainText(
      /Lento: \d\/\d.*Rápido: sin probar/,
    );
    await press(page, "Volver");

    await press(page, /^Más técnicas/);
    await press(page, "Empezar: Tapping");
    const tapping = page.locator(".tested li", { hasText: "Tapping" });
    await expect(tapping).toContainText(/\d+ notas/, { timeout: 70_000 });
    await press(page, "Volver");

    await press(page, /^Improvisar y tablaturas/);
    await press(page, "Empezar: Improvisar");
    await expect(page.getByText("Improvisá lo que quieras con el metrónomo.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/^Rápido · 140 bpm$/i)).toBeVisible({ timeout: 70_000 });
    await press(page, "Terminar");
    await expect(page.locator(".tested li")).toContainText(/Lento: \d+ notas/);
  });
});

test("the camera finds the neck, and each pass has its film", async ({ baseURL }, info) => {
  test.setTimeout(240_000);
  const wav = info.outputPath("tapping.wav");
  const neck = info.outputPath("neck.y4m");
  const notes = Array.from({ length: 80 }, (_, i) => ({ at: 9 + 2 * i, midi: 55 }));
  writeBass(wav, [...CALIBRATION, ...notes], 180);
  writeNeck(neck);
  await openTests(
    wav,
    baseURL,
    async (page) => {
      await press(page, /^Más técnicas/);
      await press(page, "Empezar: Tapping");
      const row = page.locator(".tested li", { hasText: "Tapping" });
      await expect(row).toContainText(/\d+ notas/, { timeout: 200_000 });
      await row.getByRole("button", { name: /^Tapping/ }).click();
      await expect(page.getByLabel("Escuchar lo que tocaste")).toBeVisible();
      const film = page.locator(".pass-player video");
      await expect
        .poll(() => film.evaluate((each: HTMLVideoElement) => each.videoWidth))
        .toBeGreaterThan(0);
    },
    neck,
  );
});
