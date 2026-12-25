import { expect, type Locator, type Page, test } from "@playwright/test";
import { fits, go, openWith } from "./app.ts";
import { CALIBRATION, writeBass } from "./bass.ts";

/** The first note of the second bar: two digits are one fret, and a letter is a technique. */
async function editFromTheKeyboard(page: Page, bars: Locator) {
  const bar = bars.nth(1);
  await bar.press("Enter");
  await page.keyboard.type("12");
  await expect(bar).toHaveAttribute("aria-label", /: 12/);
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
