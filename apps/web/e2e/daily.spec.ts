import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { CALIBRATION, writeBass } from "./bass.ts";

async function visit(browser: Browser, baseURL: string | undefined): Promise<Page> {
  const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Tu progreso" })).toBeEnabled();
  return page;
}

/** A backup where some exercises were answered right, days ago. */
function backup(answers: Record<string, number>, daysAgo: number) {
  let n = 0;
  const event = (type: string, payload: object) => {
    n++;
    return {
      id: `e${n}`,
      deviceId: "phone",
      deviceSeq: n,
      profileId: "0-phone",
      sessionId: null,
      type,
      schemaVersion: 1,
      occurredAt: Date.now() - daysAgo * 86_400_000 + n,
      tzOffsetMin: -new Date().getTimezoneOffset(),
      payload,
    };
  };
  const events = [event("profile.created", { name: "" })];
  for (const [exerciseId, count] of Object.entries(answers)) {
    for (let i = 0; i < count; i++) {
      events.push(
        event("attempt.recorded", {
          exerciseId,
          itemKey: "string:28:0",
          step: null,
          expected: { string: 0, pitchClass: 0, pattern: null, root: null },
          played: null,
          outcome: "correct",
          responseMs: null,
        }),
      );
    }
  }
  return Buffer.from(JSON.stringify({ format: "bassup-progress", version: 1, events }));
}

async function load(page: Page, buffer: Buffer) {
  await page.getByRole("button", { name: "Tu progreso" }).click();
  const file = { name: "b.json", mimeType: "application/json", buffer };
  await page.locator("input[type=file]").setInputFiles(file);
  await expect(page.getByText(/^Intentos sumados/)).toBeVisible();
  await page.getByRole("button", { name: "Volver" }).click();
}

test("a day without a microphone counts for the streak and opens nothing", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const page = await visit(browser, baseURL);
  await expect(page.getByText("Sin racha")).toBeVisible();
  await expect(page.locator(".goals li")).toHaveCount(3);
  await page.getByRole("button", { name: "1 min", exact: true }).click();
  await page.getByLabel("Practicar sin micrófono").check();
  await page.getByRole("button", { name: "Empezar" }).click();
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
  // A minute is a single exercise.
  await expect(page.getByRole("heading", { name: "1 min" })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByText("Objetivos de hoy: 1 de 3 · Racha: 1 día")).toBeVisible();
  await page.getByRole("button", { name: "Listo" }).click();
  await expect(page.locator(".goals .done")).toHaveCount(1);
  await page.getByRole("button", { name: "Camino" }).click();
  await expect(page.locator(".path > .open")).toHaveCount(1);
  await expect(page.locator(".path .list .done")).toHaveCount(0);
  await page.close();
});

test("follows a series with metronome without a microphone", async ({ browser, baseURL }) => {
  const page = await visit(browser, baseURL);
  await page.getByLabel("Practicar sin micrófono").check();
  await page.getByRole("button", { name: "Modo libre" }).click();
  const help = page.getByRole("button", { name: "Ayuda: Pulso en una nota" });
  await help.click();
  await expect(page.getByRole("dialog", { name: "El pulso" })).toBeVisible();
  await page.getByRole("button", { name: "Cerrar" }).click();
  await page.getByRole("button", { name: "Pulso en una nota", exact: true }).click();
  await expect(page.getByRole("heading", { name: "El pulso" })).toBeVisible();
  await page.getByRole("button", { name: "Empezar" }).click();
  await expect(page.getByText("60 bpm")).toBeVisible();
  await expect(page.getByRole("heading", { name: "4", exact: true })).toBeVisible();
  await expect(page.locator(".series .active")).toHaveCount(1);
  await help.click();
  await page.getByRole("button", { name: "Cerrar" }).click();
  await expect(page.getByRole("button", { name: "Seguir" })).toBeVisible();
  await page.getByRole("button", { name: "Terminar" }).click();
  await expect(page.getByRole("heading", { name: "Modo libre" })).toBeVisible();
  // It is only explained once.
  await page.getByRole("button", { name: "Pulso en una nota", exact: true }).click();
  await expect(page.getByText("60 bpm")).toBeVisible();
  await page.close();
});

test("passing a unit opens the next one, and goals review what is known", async ({
  browser,
  baseURL,
}) => {
  const page = await visit(browser, baseURL);
  await expect(page.getByRole("button", { name: "Ya sé tocar" })).toBeVisible();
  await load(page, backup({ "open-strings": 10, "random-low": 10 }, 8));
  await expect(page.getByRole("button", { name: "Ya sé tocar" })).toBeHidden();
  await expect(page.locator(".goals")).toContainText("Una nota por todo el mástil");
  await expect(page.locator(".goals")).toContainText(/Cuerdas al aireMástil|Notas al azar hasta/);
  await page.getByRole("button", { name: "Camino" }).click();
  await expect(page.locator(".path > .done")).toHaveCount(1);
  await expect(page.locator(".path > .open")).toHaveCount(1);
  await expect(page.locator(".path > .locked")).toHaveCount(7);
  await page.close();
});

test("offers to go on when the microphone fails", async ({ browser, baseURL }) => {
  const page = await visit(browser, baseURL);
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("no", "NotFoundError");
    };
  });
  await page.getByRole("button", { name: "Empezar" }).click();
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
  writeBass(wav, [...CALIBRATION, ...notes], 100);
  const browser = await chromium.launch({
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${wav}`,
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  try {
    await run(await visit(browser, baseURL));
  } finally {
    await browser.close();
  }
}

test("a minute of practice ends by itself and counts", async ({ baseURL }, info) => {
  test.setTimeout(150_000);
  await openStrings(info.outputPath("day.wav"), baseURL, async (page) => {
    await page.getByRole("button", { name: "1 min", exact: true }).click();
    await page.getByRole("button", { name: "Empezar" }).click();
    // With help: a wrong note may change the text at once, but not the neck.
    await expect(page.getByRole("img", { name: "Al aire" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Listo" })).toBeVisible({ timeout: 110_000 });
    await expect(page.locator(".list")).toContainText(/Cuerdas al aire \d+\/\d+/);
    await expect(page.getByText("Racha: 1 día")).toBeVisible();
  });
});

test("a test asks from memory and goes on by itself", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  await openStrings(info.outputPath("test.wav"), baseURL, async (page) => {
    await page.getByRole("button", { name: "Ya sé tocar" }).click();
    await page.getByRole("button", { name: "Rendir la etapa" }).first().click();
    const heading = (name: string) => page.getByRole("heading", { name, exact: true });
    await expect(heading("Cuerdas al aire")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("De memoria")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Mirá dónde está")).toBeHidden();
    await expect(heading("Notas al azar hasta el traste 3")).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(heading("Todavía no")).toBeVisible();
    await expect(page.locator(".list")).toContainText(/Cuerdas al aire \d+\/\d+/);
  });
});
