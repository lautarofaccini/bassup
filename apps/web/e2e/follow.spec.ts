import { expect, type Page, test } from "@playwright/test";
import { calibrate, fits, go, practise, withPlucks } from "./app.ts";
import { saveInDownloads } from "./bass.ts";
import { returning } from "./returning.ts";

test.use({
  locale: "es-AR",
  storageState: ({ baseURL }, use) => use(returning(baseURL)),
  launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
});

const asks = (page: Page, note: string) =>
  expect(page.getByRole("heading", { name: note, exact: true })).toBeVisible({ timeout: 8000 });

test("a bass that is flat plays the lesson, and a missed note does not stop it", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const pluck = await withPlucks(page);
  await page.goto("/");
  await practise(page, "Mástil", "Traste por traste");
  await calibrate(page, pluck);
  // Between two notes, almost a semitone below the ones that are asked.
  const FLAT = 0.45;
  /** What is new waits for its first note. */
  const play = async (heading: string, notes: readonly number[]) => {
    await asks(page, heading);
    await page.waitForTimeout(400);
    for (const midi of notes) {
      await pluck(midi - FLAT);
      await page.waitForTimeout(600);
    }
  };
  // The open string and twelve frets, in parts that are joined with the one before.
  const string = Array.from({ length: 13 }, (_, fret) => 28 + fret);
  const parts = [string.slice(0, 3), string.slice(3, 7), string.slice(7, 10), string.slice(10)];
  for (const [i, part] of parts.entries()) {
    await play("Notas nuevas", part);
    if (i > 0) await play("Todas juntas", [...(parts[i - 1] ?? []), ...part]);
  }
  // Without looking: one that is not in the series, and the player goes on.
  const down = string.toReversed().slice(1);
  await play("De memoria", [28, 45, ...string.slice(2), ...down]);
  // It gets to the end, and only then that part comes back.
  await expect(page.getByRole("heading", { name: "Otra vez" })).toBeVisible({ timeout: 6000 });
  await expect(page.getByText("La 4ª cuerda está baja. Afinala.")).toBeVisible();
});

test("the fast one is shown, played whole and corrected at the end", async ({ page }) => {
  test.setTimeout(150_000);
  await saveInDownloads(page);
  const pluck = await withPlucks(page);
  await page.goto("/");
  await go(page, "Mi equipo");
  const press = (name: string | RegExp) => page.getByRole("button", { name }).first().click();
  await press("Más opciones");
  await press("Testeo");
  await page.getByLabel("Filmar con la cámara").uncheck();
  await press(/^Mástil/);
  await press("Empezar: Los puntos del mástil");
  await calibrate(page, pluck);

  // The slow one is left at once: it is for later.
  await asks(page, "Notas nuevas");
  for (let i = 0; i < 40; i++) {
    if (await page.getByText("Se corrige al final.").isVisible()) break;
    const skip = page.getByRole("button", { name: "Saltar" }).first();
    if (await skip.isVisible()) await skip.click();
    await page.waitForTimeout(400);
  }
  await expect(page.getByText(/Tocala de corrido/)).toBeVisible();
  await expect(page.getByText("Mirá y escuchá")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/^Tu turno/)).toBeVisible({ timeout: 20_000 });
  await fits(page, "whole");
  await page.waitForTimeout(600);
  // Two strings: one note is another one, and one is not played.
  const played = [31, 36, 42, 46, 41, 36, 31, 33, 38, 43, 43, 38, 33];
  for (const midi of played) {
    await pluck(midi);
    await page.waitForTimeout(450);
  }
  await expect(page.getByRole("heading", { name: "12 de 14 notas" })).toBeVisible({
    timeout: 12_000,
  });
  await expect(page.locator(".series .bad")).toHaveCount(2);
  await expect(page.getByText(/1 nota no se escuchó/)).toBeVisible();

  // Only this one is saved, without a ZIP.
  const row = page.locator(".tested li", { hasText: "Los puntos del mástil" });
  await expect(row).toContainText("Rápido: 12/14", { timeout: 15_000 });
  await row.getByRole("button", { name: /^Los puntos/ }).click();
  const names: string[] = [];
  page.on("download", (each) => names.push(each.suggestedFilename()));
  await press(/^Guardar esta prueba · \d+ MB/);
  await expect
    .poll(() => names.map((name) => name.replace(/^.*\d{4}/, "")).toSorted())
    .toEqual(expect.arrayContaining(["-dots-fast-1.wav", ".txt"]));
});

test("the tuner stays on the string when a phone loses its lows", async ({ page }) => {
  const pluck = await withPlucks(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Afinador" }).click();
  await expect(page.getByText("Tocala y dejala sonar")).toBeVisible();
  await page.waitForTimeout(1500);
  await pluck(27.55, true);
  await expect(page.getByText("Subila")).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(1500);
  await expect(page.getByText("Subila")).toBeVisible();
  await expect(page.getByText(/^Suena/)).toHaveCount(0);
  await pluck(28, true);
  await expect(page.getByText("¡Afinada!")).toBeVisible({ timeout: 5000 });
});
