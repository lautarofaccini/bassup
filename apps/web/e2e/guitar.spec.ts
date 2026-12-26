import { expect, test } from "@playwright/test";
import { choose, go, openWith, practise } from "./app.ts";
import { CALIBRATION, chord, writeBass } from "./bass.ts";
import { returning } from "./returning.ts";

const EM = [40, 47, 52, 55, 59, 64];
const AM = [45, 52, 57, 60, 64];
/** Without its fifth string. */
const EM_SILENT = [40, 52, 55, 59, 64];
const E = [40, 47, 52, 56, 59, 64];
const TAB = `e|-----0---------|
B|---1---1-------|
G|-0-------0-----|
D|---------------|
A|---------------|
E|---------------|`;

test.describe("one instrument and the other", () => {
  test.use({ storageState: { cookies: [], origins: [] }, locale: "es-AR" });

  test("each one has its tuning, its path and its tablatures", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Bajo" }).click();
    await page.getByLabel("Afinación").selectOption({ label: "Drop D: D A D G" });
    await page.getByRole("button", { name: "Empezar de cero" }).click();

    // A new instrument is prepared, and there is a way back.
    const change = page.getByRole("button", { name: /^Cambiar de instrumento/ });
    const pick = (name: RegExp) => page.getByRole("dialog").getByRole("button", { name }).click();
    await change.click();
    await pick(/^Guitarra/);
    await expect(page.getByRole("heading", { name: /guitarra/i })).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(change).toHaveAccessibleName(/Bajo$/);
    await change.click();
    await pick(/^Guitarra/);
    await page.getByRole("button", { name: "7", exact: true }).click();
    await page.getByRole("button", { name: "Empezar de cero" }).click();
    await expect(change).toHaveAccessibleName(/Guitarra$/);

    await choose(page, "Acordes", "Primeros acordes");
    await go(page, "Tocar");
    await page.locator("input[type=file]").setInputFiles({
      name: "arpegio.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(TAB),
    });
    await expect(page.getByRole("heading", { name: "arpegio" })).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("button", { name: /arpegio/ }).first()).toBeVisible();

    // The second time nothing is asked again.
    await change.click();
    await pick(/^Bajo/);
    await go(page, "Tocar");
    await expect(page.getByRole("heading", { name: "Improvisar" })).toBeVisible();
    await expect(page.getByRole("button", { name: /arpegio/ })).toHaveCount(0);
    await go(page, "Mi equipo");
    await expect(page.getByLabel("Afinación").locator("option:checked")).toContainText("Drop D");
    await go(page, "Camino");
    await expect(page.locator(".closed", { hasText: "Cambios y rasguido" })).toHaveCount(0);
  });
});

test("hears each string of a chord while the others ring, and then the strums", async ({
  baseURL,
}, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("chords.wav");
  const calibration = CALIBRATION.map((note) => ({ ...note, midi: 45 }));
  const strums = [EM_SILENT, AM, E, EM_SILENT, AM, E].flatMap((midis, i) =>
    chord(32 + 2 * i, midis, 0.012, 1.8),
  );
  writeBass(
    wav,
    [
      ...calibration,
      ...chord(10, EM, 1, 6.8),
      ...chord(17, AM, 1, 5.8),
      ...chord(24, E, 1, 6.8),
      ...strums,
    ],
    60,
  );
  await openWith(
    wav,
    baseURL,
    async (page) => {
      await practise(page, "Acordes", "Primeros acordes");
      await expect(page.getByText("Todas sus cuerdas juntas")).toBeVisible({ timeout: 40_000 });
      await expect(page.getByText("no sonó la cuerda 5")).toBeVisible({ timeout: 12_000 });
      await page.waitForTimeout(6_000);
      await page.getByRole("button", { name: "Terminar" }).click();
      // Two laps of three chords, and nothing that was not played.
      await expect(page.getByRole("heading", { name: "6 de 6 a la primera" })).toBeVisible();
    },
    false,
    "guitar",
  );
});

test("a series of chords follows the metronome", async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    locale: "es-AR",
    storageState: returning(baseURL, false, "guitar"),
    ...(baseURL && { baseURL }),
  });
  await go(await page.goto("/").then(() => page), "Mi equipo");
  await page.getByRole("switch", { name: "Micrófono" }).click();
  await practise(page, "Cambios y rasguido", "De un acorde a otro");
  await expect(page.locator(".neck")).toBeAttached();
  await expect(page.locator(".pick").first()).toBeVisible();
  await page.getByRole("button", { name: "Terminar" }).click();
  // An arpeggio goes through the strings of the chord: the sixth and then the third.
  await practise(page, "Cambios y rasguido", "Arpegio, una nota por tiempo");
  await expect(page.locator(".series li").first()).toContainText("6");
  await expect(page.locator(".series li").nth(1)).toContainText("3");
  await page.close();
});

/** E minor on every beat, whenever the count starts. */
const strumming = (seconds: number, beat: number) => [
  ...CALIBRATION.map((note) => ({ ...note, midi: 45 })),
  ...Array.from({ length: seconds / beat }, (_, i) =>
    chord(9 + i * beat, EM, 0.008, 0.9 * beat),
  ).flat(),
];

test("tells the chords of a series apart", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("series.wav");
  writeBass(wav, strumming(60, 1), 80);
  await openWith(
    wav,
    baseURL,
    async (page) => {
      await practise(page, "Cambios y rasguido", "De un acorde a otro");
      await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({
        timeout: 30_000,
      });
      // E minor was right, and the next one was another chord.
      await expect(page.getByRole("heading", { name: "1 de 2 acordes" })).toBeVisible({
        timeout: 40_000,
      });
    },
    false,
    "guitar",
  );
});

test("hears the chords of a tablature", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("tab.wav");
  writeBass(wav, strumming(75, 60 / 80), 90);
  const frets = [0, 0, 0, 2, 2, 0];
  const rows = frets.map((fret, i) => `${"eBGDAE"[i]}|${`${fret}---`.repeat(4)}|`);
  await openWith(
    wav,
    baseURL,
    async (page) => {
      await go(page, "Tocar");
      await page.locator("input[type=file]").setInputFiles({
        name: "Rasguido.txt",
        mimeType: "text/plain",
        buffer: Buffer.from(`80 BPM\n${rows.join("\n")}\n`),
      });
      await expect(page.getByRole("heading", { name: "Rasguido" })).toBeVisible();
      await page.getByLabel("BPM").fill("80");
      await page.getByLabel("BPM").press("Enter");
      await expect(page.getByText("100 %")).toBeVisible();
      await page.getByRole("button", { name: "Practicar 1 compás" }).click();
      await expect(page.getByRole("heading", { name: /¡Perfecta!|¡Bien!/ })).toBeVisible({
        timeout: 60_000,
      });
    },
    false,
    "guitar",
  );
});
