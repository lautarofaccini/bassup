import { expect, type Locator, type Page, test } from "@playwright/test";
import { fits, go, openWith } from "./app.ts";
import { CALIBRATION, writeBass } from "./bass.ts";

/** The first note of the second bar: two digits are one fret, and a letter is a technique. */
async function editFromTheKeyboard(page: Page, bars: Locator) {
  const bar = bars.nth(1);
  await bar.press("Enter");
  await page.keyboard.type("12");
  await expect(bar).toHaveAttribute("aria-label", /: 12/);
  await expect(page.getByLabel("Traste")).toHaveValue("12");
  await page.getByLabel("Traste").fill("7");
  await expect(bar).toHaveAttribute("aria-label", /: 7/);
  await page.keyboard.press("Control+z");
  await expect(bar).toHaveAttribute("aria-label", /: 12/);
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(bar).not.toHaveAttribute("aria-label", /: 12/);
  await page.keyboard.press("x");
  await expect(bar).toHaveAttribute("aria-label", /: x/);
}

test("an improvisation becomes a tablature that can be corrected and kept", async ({
  baseURL,
}, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("jam.wav");
  // Only sixteenths of 80 BPM from each other: the count can start at any moment.
  const beat = 60 / 80;
  const riff = [33, null, 36, 38].flatMap((midi, i) =>
    Array.from({ length: 24 }, (_, bar) => ({
      at: 9 + (4 * bar + i) * beat,
      midi,
      length: 0.6,
    })),
  );
  writeBass(wav, [...CALIBRATION, ...riff], 82);
  await openWith(wav, baseURL, async (page) => {
    await go(page, "Tocar");
    await page.getByLabel("Tonalidad").selectOption("9");
    await page.getByLabel("Guitarra de fondo").selectOption("minor-rock");
    await page.getByRole("button", { name: "La escala" }).click();
    await page.getByRole("button", { name: "Empezar a improvisar" }).click();
    await expect(page.getByRole("heading", { name: "Am" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Después: F")).toBeVisible();
    await expect(page.getByRole("heading", { name: "F" })).toBeVisible();
    await page.waitForTimeout(4000);
    await page.getByRole("button", { name: "Terminar" }).click();

    const bars = page.locator(".measure");
    await expect(bars.first()).toBeVisible({ timeout: 30_000 });
    // The four notes of the riff, in any order: a bar can start with any of them.
    const second = (await bars.nth(1).getAttribute("aria-label")) ?? "";
    expect(second.split(": ")[1]?.split(" ").toSorted().join(" ")).toMatch(/^\d+ \d+ \d+ x$/);

    await page.getByRole("button", { name: "Escuchar lo que toqué" }).click();
    await expect(page.locator(".measure .now")).toBeAttached();
    await page.getByRole("button", { name: "Parar" }).click();
    await page.getByRole("button", { name: "Escuchar la tablatura" }).click();
    await page.getByRole("button", { name: "Parar" }).click();

    await fits(page, "tablature");
    await editFromTheKeyboard(page, bars);
    const edited = await bars.nth(1).getAttribute("aria-label");
    await page.getByLabel("Desde el compás").selectOption({ label: "2" });
    await page.getByLabel("Hasta el compás").selectOption({ label: "2" });
    await page.getByLabel("Nombre").fill("Riff");
    await page.getByRole("button", { name: "Guardar 1 compás" }).click();
    await expect(page.getByText("Guardada en Tocar.")).toBeVisible();

    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: /^Riff/ }).click();
    await expect(bars).toHaveCount(1);
    await expect(bars).toHaveAttribute("aria-label", String(edited).replace("2:", "1:"));
    await expect(page.getByRole("button", { name: "Escuchar lo que toqué" })).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Borrar: Riff" }).click();
    await page.getByRole("button", { name: "Borrar para siempre: Riff" }).click();
    await expect(page.locator(".kept")).toHaveCount(0);
  });
});

test("an improvisation is kept with its film", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("film.wav");
  const notes = Array.from({ length: 60 }, (_, i) => ({ at: 9 + i, midi: 33, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, ...notes], 80);
  await openWith(
    wav,
    baseURL,
    async (page) => {
      await go(page, "Tocar");
      const tempo = page.getByLabel("BPM");
      await tempo.fill("83");
      await tempo.press("Enter");
      await page.getByRole("button", { name: "Más rápido" }).click();
      await expect(tempo).toHaveValue("88");
      await page.getByRole("button", { name: "Empezar a improvisar" }).click();
      await page.getByRole("button", { name: "Empezar ya" }).click({ timeout: 40_000 });
      await expect(page.getByRole("heading", { name: "Improvisá", exact: true })).toBeVisible({
        timeout: 20_000,
      });
      await page.waitForTimeout(9000);
      await page.getByRole("button", { name: "Terminar" }).click();

      const film = page.locator(".film video");
      const time = () => film.evaluate((video) => (video as HTMLVideoElement).currentTime);
      const isLoaded = () => film.evaluate((video) => (video as HTMLVideoElement).videoWidth > 0);
      await expect(film).toBeVisible({ timeout: 40_000 });
      await expect.poll(isLoaded).toBe(true);
      await fits(page, "tablature with a film");
      await page.getByRole("button", { name: "Escuchar lo que toqué" }).click();
      const before = await time();
      await expect.poll(time).toBeGreaterThan(before + 1);
      await page.getByRole("button", { name: "Parar" }).click();

      await page.getByLabel("Nombre").fill("Con video");
      await expect(page.getByLabel(/^Guardar el video \(\d+ MB\)$/)).toBeChecked();
      await page.getByRole("button", { name: /^Guardar \d+ comp/ }).click();
      await expect(page.getByText("Guardada en Tocar.")).toBeVisible();
      await page.getByRole("button", { name: "Volver" }).click();
      await page.getByRole("button", { name: /^Con video/ }).click();
      await expect.poll(isLoaded).toBe(true);
    },
    true,
  );
});
