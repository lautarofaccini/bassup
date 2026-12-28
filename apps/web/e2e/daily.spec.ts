import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { choose, fits, go, startDay, withoutMicrophone } from "./app.ts";
import { backup, load } from "./backup.ts";
import { CALIBRATION, writeBass } from "./bass.ts";
import { returning } from "./returning.ts";

const FAKE = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  "--autoplay-policy=no-user-gesture-required",
];

async function visit(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const page = await browser.newPage({
    locale: "es-AR",
    storageState: returning(baseURL),
    ...(baseURL && { baseURL }),
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Empezar" })).toBeEnabled();
  return page;
}

test("a day without a microphone counts for the streak and opens nothing", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(200_000);
  const page = await visit(browser, baseURL);
  await expect(page.getByRole("heading", { name: "Sin racha" })).toBeVisible();
  await expect(page.locator(".goals li")).toHaveCount(3);
  await withoutMicrophone(page);
  await startDay(page);
  await expect(page.getByText("Empezamos con")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cuerdas al aire" })).toBeVisible();
  await expect(page.getByText("se toca sin pisar ningún traste")).toBeVisible();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByText("Mirá dónde está y tocala")).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "Menos tiempo" }).click();
  await expect(page.getByText("Buscala y tocala")).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText("Es esta")).toBeVisible();
  await page.getByRole("button", { name: "Pausa" }).click();
  const before = await page.locator("h1").textContent();
  await page.waitForTimeout(4000);
  expect(await page.locator("h1").textContent()).toBe(before);
  await page.getByRole("button", { name: "Seguir" }).click();
  // Another exercise comes by itself.
  await expect(page.getByText("Ahora", { exact: true })).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: "Terminar" }).click();
  await expect(page.getByRole("heading", { name: "2 min" })).toBeVisible();
  await expect(page.getByText("Objetivos de hoy: 1 de 3 · Racha: 1 día")).toBeVisible();
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(page.locator(".goals .done")).toHaveCount(1);
  await go(page, "Camino");
  await expect(page.locator(".disciplines > li")).toHaveCount(10);
  await expect(page.locator(".track .done")).toHaveCount(0);
  await page.close();
});

test("follows a series with metronome without a microphone", async ({ browser, baseURL }) => {
  const page = await visit(browser, baseURL);
  await withoutMicrophone(page);
  await choose(page, "Tempo y ritmo", "Pulso en una nota");
  const help = page.getByRole("button", { name: "Ayuda: Pulso en una nota" });
  await help.click();
  await expect(page.getByRole("dialog", { name: "El pulso" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar" }).click();
  const start = page.getByRole("button", { name: "Practicar: Pulso en una nota" });
  await start.click();
  await expect(page.getByRole("heading", { name: "El pulso" })).toBeVisible();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByLabel("BPM")).toHaveValue("60");
  await expect(page.getByRole("heading", { name: "4", exact: true })).toBeVisible();
  await expect(page.locator(".series .active")).toHaveCount(1);
  await help.click();
  await page.getByRole("button", { name: "Cerrar" }).click();
  await expect(page.getByRole("button", { name: "Seguir" })).toBeVisible();
  await page.getByRole("button", { name: "Terminar" }).click();
  await expect(page.getByRole("heading", { name: "Camino" })).toBeVisible();
  // It is only explained once.
  await start.click();
  await expect(page.getByLabel("BPM")).toHaveValue("60");
  await page.close();
});

test("each discipline goes on by itself, and goals take what comes next of each", async ({
  browser,
  baseURL,
}) => {
  const page = await visit(browser, baseURL);
  await go(page, "Camino");
  await expect(page.getByRole("button", { name: "Encontrar mi nivel" })).toBeVisible();
  await load(page, backup({ "open-strings": 10, "random-low": 10 }, 8));
  await go(page, "Hoy");
  await expect(page.locator(".goals")).toContainText("Una nota por todo el mástil");
  await expect(page.locator(".goals")).toContainText("Pulso en una nota");
  await expect(page.locator(".goals")).toContainText(/Uno a elección$/);
  await go(page, "Camino");
  await expect(page.locator(".opened .done")).toHaveCount(2);
  await expect(page.locator(".chosen-step")).toContainText("Una nota por todo el mástil");
  // Enough to start with intervals and scales, and not with technique: it also needs the pulse.
  await expect(page.locator(".track .open")).toHaveCount(8);
  await page.close();
});

test("shows what goes badly, keeps what is needed most and lets choose the rest", async ({
  browser,
  baseURL,
}) => {
  const page = await visit(browser, baseURL);
  await go(page, "Camino");
  const answers = { "open-strings": 10, "random-low": 10, "tempo-pulse": [2, 6] } as const;
  await load(page, backup(answers, 8));
  await withoutMicrophone(page);
  const start = page.getByRole("button", { name: /^Empezar: / });
  const options = page.locator("button.open");
  // With little time, everything is chosen.
  await start.click();
  await expect(page.locator(".fixed li")).toHaveCount(0);
  await expect(options.first()).toContainText("Pulso en una nota");
  await expect(options.first()).toContainText("25 % bien");
  for (let i = 0; i < 3; i++) await options.nth(i).click();
  await expect(page.getByRole("status")).toHaveText("Elegiste 3 de 3");
  await expect(options.nth(3)).toBeDisabled();
  await options.nth(0).click();
  await expect(options.nth(3)).toBeEnabled();
  await page.getByRole("button", { name: "Volver" }).click();
  // With more, what is needed most stays.
  await page.getByRole("button", { name: "15 min", exact: true }).click();
  await start.click();
  await expect(page.locator(".fixed li")).toHaveCount(2);
  const [first = ""] = (await page.locator(".fixed li span").first().innerText()).split("\n");
  await page.getByRole("button", { name: "Escalas", exact: true }).click();
  // Also one that comes later on.
  await options.last().click();
  const own = await options.last().locator("span").innerText();
  await expect(page.getByRole("status")).toHaveText("Elegiste 1 de 3");
  await start.click();
  await expect(page.getByRole("heading", { name: first, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Terminar" }).click();
  await page.getByRole("button", { name: "Listo" }).click();
  // Alone, it is the only one of the day.
  await page.getByRole("button", { name: "5 min", exact: true }).click();
  await start.click();
  await page.getByRole("button", { name: "Escalas", exact: true }).click();
  await options.last().click();
  await start.click();
  await expect(page.getByRole("heading", { name: own, exact: true })).toBeVisible();
  await page.close();
});

test("offers to go on when the microphone fails", async ({ browser, baseURL }) => {
  const page = await visit(browser, baseURL);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("no", "NotFoundError");
    };
  });
  await startDay(page);
  await expect(page.getByText("No encontré ningún micrófono.")).toBeVisible();
  await page.getByRole("button", { name: "Practicar sin micrófono" }).click();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByText("Sin micrófono: suma a tu racha")).toBeVisible({ timeout: 10_000 });
  await page.close();
});

/** The open strings, up and down, again and again, as microphone. */
async function openStrings(
  wav: string,
  baseURL: string | undefined,
  run: (page: Page) => Promise<void>,
) {
  const lap = [28, 33, 38, 43, 38, 33];
  const notes = Array.from({ length: 90 }, (_, i) => ({
    at: 11 + 0.9 * i,
    midi: lap[i % 6] ?? 28,
    length: 0.8,
  }));
  await withBass(wav, baseURL, notes, run);
}

test("a practice goes on by itself and counts", async ({ baseURL }, info) => {
  test.setTimeout(200_000);
  await openStrings(info.outputPath("day.wav"), baseURL, async (page) => {
    await startDay(page, ["Cuerdas al aire", "Pulso en una nota"]);
    // With help: a wrong note may change the text at once, but not the neck.
    await expect(page.getByRole("img", { name: "Al aire" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Ahora", { exact: true })).toBeVisible({ timeout: 140_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.locator(".list")).toContainText(/Cuerdas al aire \d+\/\d+/);
    await expect(page.getByText("Racha: 1 día")).toBeVisible();
    // A long practice has many exercises.
    await page.locator(".list").evaluate((list) => {
      for (let i = 0; i < 11; i++) list.append(list.children[0]?.cloneNode(true) ?? "");
    });
    await fits(page, "summary of a session");
  });
});

/** Opens the app with a recording as microphone. */
async function withBass(
  wav: string,
  baseURL: string | undefined,
  notes: { at: number; midi: number; length?: number }[],
  run: (page: Page) => Promise<void>,
  seconds = 100,
) {
  writeBass(wav, [...CALIBRATION, ...notes], seconds);
  const browser = await chromium.launch({
    args: [...FAKE, `--use-file-for-fake-audio-capture=${wav}`],
  });
  try {
    await run(await visit(browser, baseURL));
  } finally {
    await browser.close();
  }
}

test("finds the level of who keeps the pulse and not the rests", async ({ baseURL }, info) => {
  test.setTimeout(240_000);
  // On every beat, also on the rests.
  const notes = Array.from({ length: 220 }, (_, i) => ({ at: 9.1 + i, midi: 36, length: 0.6 }));
  await withBass(
    info.outputPath("pulse.wav"),
    baseURL,
    notes,
    async (page) => {
      await choose(page, "Tempo y ritmo", "Pulso en una nota");
      await page.getByRole("button", { name: "Evaluar: Tempo y ritmo" }).click();
      const heading = (name: string) => page.getByRole("heading", { name, exact: true });
      await expect(heading("Negras y silencios")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("Tocar parejo y respetar los silencios.")).toBeVisible();
      await expect(page.getByRole("button", { name: "No me sale" })).toBeVisible({
        timeout: 15_000,
      });
      await expect(heading("Pulso en una nota")).toBeVisible({ timeout: 90_000 });
      await expect(heading("Tu nivel")).toBeVisible({ timeout: 90_000 });
      await expect(page.locator(".level-bar .done")).toHaveCount(1);
      await page.getByRole("button", { name: "Listo" }).click();
      await expect(page.locator(".goals")).toContainText("Cuerdas al aire a tempo");
      await expect(page.locator(".goals .done")).toHaveCount(0);
      // It is saved.
      await page.reload();
      await choose(page, "Tempo y ritmo", "Pulso en una nota");
      await expect(page.getByRole("button", { name: "Evaluar de nuevo: Tempo" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Seguir buscando mi nivel" })).toBeVisible();
    },
    230,
  );
});

test("an evaluation never shows the answer, and waits when nobody plays", async ({
  baseURL,
}, info) => {
  test.setTimeout(120_000);
  await withBass(info.outputPath("silence.wav"), baseURL, [], async (page) => {
    await choose(page, "Teoría", "¿Cuál es la quinta?");
    await page.getByRole("button", { name: "Evaluar: Teoría" }).click();
    await expect(page.getByRole("heading", { name: "¿Qué nota es?" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(/^Tercera (mayor|menor) de C/)).toBeVisible();
    await expect(
      page.getByText("Tres toques rápidos al aire en la 1ª cuerda: No la sé"),
    ).toBeVisible();
    await page.getByRole("button", { name: "No la sé" }).click();
    await expect(page.getByText("Vamos con otra")).toBeVisible();
    await expect(page.getByRole("img", { name: /Traste|Al aire/ })).toBeHidden();
    await page.getByRole("button", { name: "No la sé" }).click();
    await expect(page.getByRole("heading", { name: "¿Cuál es la quinta?" })).toBeVisible({
      timeout: 10_000,
    });
    // It stays there, without counting it as a mistake.
    await page.waitForTimeout(25_000);
    const asked = await page.locator(".where").innerText();
    await page.waitForTimeout(12_000);
    expect(await page.locator(".where").innerText()).toBe(asked);
    await expect(page.getByRole("heading", { name: "En pausa" })).toBeHidden();
    await expect(page.getByRole("img", { name: /Traste|Al aire/ })).toBeHidden();
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText("Esta vez no hay respuestas para contar.")).toBeVisible();
  });
});
