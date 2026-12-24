import { expect, test } from "@playwright/test";
import { openWith } from "./app.ts";
import { CALIBRATION, writeBass } from "./bass.ts";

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
    await page.getByRole("button", { name: "Improvisar" }).click();
    await page.getByLabel("Tonalidad").selectOption("9");
    await page.getByLabel("Guitarra de fondo").selectOption("minor-rock");
    await page.getByRole("button", { name: "La escala" }).click();
    await page.getByRole("button", { name: "Empezar" }).click();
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

    // The first note of the bar, from the keyboard, becomes a muted hit.
    await bars.nth(1).press("Enter");
    await page.getByLabel("Técnica").selectOption("muted");
    await expect(bars.nth(1)).toHaveAttribute("aria-label", /: x/);
    const edited = await bars.nth(1).getAttribute("aria-label");
    await page.getByLabel("Desde el compás").selectOption({ label: "2" });
    await page.getByLabel("Hasta el compás").selectOption({ label: "2" });
    await page.getByLabel("Nombre").fill("Riff");
    await page.getByRole("button", { name: "Guardar 1 compás" }).click();
    await expect(page.getByText("Guardada en Improvisar.")).toBeVisible();

    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: /^Riff/ }).click();
    await expect(bars).toHaveCount(1);
    await expect(bars).toHaveAttribute("aria-label", String(edited).replace("2:", "1:"));
    await expect(page.getByRole("button", { name: "Escuchar lo que toqué" })).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Borrar: Riff" }).click();
    await page.getByRole("button", { name: "Borrar: Riff" }).click();
    await expect(page.getByText("Tus improvisaciones")).toHaveCount(0);
  });
});
