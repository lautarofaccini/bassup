import { readFileSync } from "node:fs";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { backup, load } from "./backup.ts";
import { CALIBRATION, saveInDownloads, writeBass } from "./bass.ts";

/** Opens the app with a recording as microphone. */
async function open(wav: string, baseURL: string | undefined, run: (page: Page) => Promise<void>) {
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      args: [
        "--use-fake-device-for-media-stream",
        "--use-fake-ui-for-media-stream",
        `--use-file-for-fake-audio-capture=${wav}`,
        "--autoplay-policy=no-user-gesture-required",
      ],
    });
    const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
    // Always asks the first questions, C and D on the E string: both are played.
    await page.addInitScript(() => {
      Math.random = () => 0;
    });
    await saveInDownloads(page);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto("/");
    await run(page);
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
  }
}

/** Starts an exercise that has no end. */
async function practise(page: Page, name: string) {
  await page.getByRole("button", { name: "Modo libre" }).click();
  await page.getByRole("button", { name, exact: true }).click();
  // The first time, its concept is explained.
  const start = page.getByRole("button", { name: "Empezar" });
  if (await start.isVisible()) await start.click();
}

/** What is known is asked from memory from the start. */
async function practiseKnown(page: Page, id: string, name: string) {
  await load(page, backup({ [id]: 10 }, 8));
  await practise(page, `${name} 100 %`);
}

/** Every text shown from now on, even if it lasts less than a check. */
async function watchTexts(page: Page) {
  await page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { seen });
    const look = () => {
      for (const each of document.querySelectorAll("h1, p")) seen.add(each.textContent ?? "");
    };
    new MutationObserver(look).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  const all = () =>
    page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen].join("\n"));
  return {
    all,
    shows: (text: string) => expect.poll(all, { timeout: 15_000 }).toContain(text),
  };
}

test("the amp test hears the first positions", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("amp.wav");
  // E string: open, 3, 5, 7 and 12. One every 3 s, after the calibration.
  const notes = [28, 31, 33, 35, 40].map((midi, i) => ({ at: 8 + 3 * i, midi }));
  writeBass(wav, [...CALIBRATION, ...notes], 60);
  await open(wav, baseURL, async (page) => {
    await page.getByRole("button", { name: "Modo testeo" }).click();
    await page.getByRole("button", { name: "Prueba con ampli" }).click();
    await expect(page.getByRole("heading", { name: "Al aire" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("6 de 20")).toBeVisible({ timeout: 25_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText("Detecté bien 5 de 5")).toBeVisible();
    const result = JSON.parse((await page.locator("pre").textContent()) ?? "");
    expect(result).toMatchObject({ right: "5/5", extra: 0, tuning: "bass-4-e" });
    for (const step of result.steps) expect(step.heard.confirmMs).toBeLessThan(120);
    const saving = page.waitForEvent("download", (each) =>
      each.suggestedFilename().endsWith("-labels.txt"),
    );
    await page.getByRole("button", { name: "Guardar todo" }).click();
    const label = JSON.parse(readFileSync(await (await saving).path(), "utf8"));
    expect(label.tuning).toEqual(["E1", "A1", "D2", "G2"]);
    expect(label.notes).toHaveLength(5);
    // The recording starts with the microphone, like the fake one.
    expect(label.notes[1]).toMatchObject({ string: 0, fret: 3 });
    expect(label.notes[1].attack - label.notes[0].attack).toBeCloseTo(3, 1);
  });
});

test("practice accepts the right note and corrects the wrong ones", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("scale.wav");
  // Every natural note from E1 to G2.
  const naturals = [28, 29, 31, 33, 35, 36, 38, 40, 41, 43];
  const notes = naturals.map((midi, i) => ({ at: 8 + 1.6 * i, midi }));
  writeBass(wav, [...CALIBRATION, ...notes], 25);
  await open(wav, baseURL, async (page) => {
    await practise(page, "Notas al azar");
    await expect(page.getByText("¡Bien!")).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText(/Tocaste [A-G] \(/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByRole("heading", { name: /\d+ de \d+ a la primera/ })).toBeVisible();
  });
});

test("the route goes on without muting, and a ringing string does not answer", async ({
  baseURL,
}, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("route.wav");
  // C on the E string, ringing for 4 s. It is also on the A string, asked next.
  const fast = [36, 48, 48].map((midi, i) => ({ at: 14 + 0.6 * i, midi, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, { at: 9, midi: 36, length: 4 }, ...fast], 60);
  await open(wav, baseURL, async (page) => {
    const { all, shows } = await watchTexts(page);
    await practise(page, "Una nota por todo el mástil");
    await expect(page.getByText("Mirá dónde está y tocala")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("img", { name: "Traste 8" })).toBeVisible();
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1500); // still ringing
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible();
    expect(await all()).not.toContain("2ª cuerda");
    // One after another, without waiting for the screen.
    await shows("2ª cuerda: D (Re)");
    await shows("1ª cuerda: G (Sol)");
    // The last one was accepted too: the route turns around.
    await expect(page.getByText("2ª cuerda: D (Re)")).toBeVisible({ timeout: 5000 });
  });
});

test("a scale is played without muting, saved and continued", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("scale.wav");
  // C major up and down: with help, and then from memory with a wrong third.
  const up = [36, 38, 40, 41, 43, 45, 47, 48];
  const scale = [...up, ...up.toReversed().slice(1)];
  const at = (start: number, notes: number[]) =>
    notes.map((midi, i) => ({ at: start + 0.5 * i, midi, length: 0.55 }));
  const second = [36, 38, 39, ...scale.slice(2)];
  writeBass(wav, [...CALIBRATION, ...at(9, scale), ...at(20, second)], 60);
  await open(wav, baseURL, async (page) => {
    const { shows } = await watchTexts(page);
    await practise(page, "Escala mayor");
    await expect(page.getByText("Escala mayor de C (Do)")).toBeVisible({ timeout: 15_000 });
    await shows("B (Si)");
    await expect(page.getByText("De memoria")).toBeVisible({ timeout: 15_000 });
    await shows("Tocaste D#/Eb (Re#/Mib)");
    await expect(page.getByRole("heading", { name: "b7" })).toHaveCount(0);
    // A busy computer may lose the sound of a note, and then it does not count.
    await expect(page.getByText(/14 de 15|13 de 14/)).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText("Escala mayor: 3 (1/2)")).toBeVisible();
    await page.reload();
    await practise(page, "Escala mayor 93 %");
    await expect(page.getByText("Escala mayor de F (Fa)")).toBeVisible({ timeout: 30_000 });
  });
});

test("practice shows the answer and then waits when nobody plays", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("silence.wav");
  writeBass(wav, CALIBRATION, 90);
  await open(wav, baseURL, async (page) => {
    await practiseKnown(page, "open-strings", "Cuerdas al aire");
    await expect(page.getByText("Está acá. Tocala para seguir.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("img", { name: /Traste|Al aire/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "En pausa" })).toBeVisible({ timeout: 60_000 });
  });
});

test("pauses and skips from the bass", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("gestures.wav");
  const three = (at: number, midi: number) =>
    [0, 0.25, 0.5].map((later) => ({ at: at + later, midi, length: 0.24 }));
  writeBass(wav, [...CALIBRATION, ...three(10, 28), { at: 14, midi: 33 }, ...three(19, 43)], 60);
  await open(wav, baseURL, async (page) => {
    await practiseKnown(page, "one-note", "Una nota por todo el mástil");
    await expect(page.getByRole("heading", { name: "En pausa" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("0 de 0 a la primera")).toBeVisible();
    await expect(page.getByText("4ª cuerda, Pausa · 1ª cuerda, Saltar")).toBeVisible();
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("2ª cuerda: D (Re)")).toBeVisible({ timeout: 8000 });
    await expect(page.getByText("0 de 1 a la primera")).toBeVisible();
  });
});

test("says the question and then listens", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("voice.wav");
  writeBass(wav, [...CALIBRATION, { at: 11, midi: 36 }], 60);
  await open(wav, baseURL, async (page) => {
    await page.evaluate(() => {
      const said: string[] = [];
      Object.assign(window, { said });
      speechSynthesis.speak = (utterance) => {
        said.push(utterance.text);
        setTimeout(() => utterance.dispatchEvent(new Event("end")), 800);
      };
    });
    await page.getByRole("button", { name: "Ajustes" }).click();
    await page.getByLabel("Decir las consignas en voz alta").check();
    await page.getByRole("button", { name: "Volver" }).click();
    await practise(page, "Una nota por todo el mástil");
    await expect(page.getByText("¡Bien!")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible({ timeout: 6000 });
    const said = await page.evaluate(() => (window as unknown as { said: string[] }).said);
    expect(said).toEqual(["cuarta cuerda, Do", "tercera cuerda, Do"]);
  });
});

test("follows a series with metronome", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("tempo.wav");
  // One C per second: the count and the series fall over some of them.
  const notes = Array.from({ length: 60 }, (_, i) => ({ at: 9.1 + i, midi: 36, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, ...notes], 80);
  await open(wav, baseURL, async (page) => {
    await practise(page, "Pulso en una nota");
    // Who never played it sees how it goes, and then decides when to start.
    await expect(page.getByText("Mirá y escuchá")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText("60 bpm")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "4", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "¡Limpia!" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("1 de 3 limpias para subir")).toBeVisible();
    await page.getByRole("button", { name: "Más rápido" }).click();
    await expect(page.getByText("65 bpm")).toBeVisible();
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText("1 de 1 series limpias")).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("heading", { name: "Modo libre" })).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Tu progreso" }).click();
    await expect(page.getByText("Pulso en una nota: 60 bpm")).toBeVisible();
    // What was played before does not stop it from starting again.
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Modo libre" }).click();
    await page.getByRole("button", { name: /^Pulso en una nota \d/ }).click();
    await expect(page.getByText("60 bpm")).toBeVisible({ timeout: 15_000 });
  });
});

test("counts what is played during the rests", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("rests.wav");
  // On every beat, also on the two rests between the notes of the figure.
  const notes = Array.from({ length: 60 }, (_, i) => ({ at: 9.1 + i, midi: 36, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, ...notes], 80);
  await open(wav, baseURL, async (page) => {
    await practise(page, "Negras y silencios");
    await expect(page.getByText("apagá la cuerda en los demás")).toBeVisible({ timeout: 15_000 });
    // The example shows how long each note rings.
    await expect(page.locator(".timeline rect")).toHaveCount(5);
    await expect(page.getByRole("heading", { name: "Silencio" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".series li")).toHaveCount(8);
    await expect(page.locator(".series .rest")).toHaveCount(3);
    await expect(page.getByRole("heading", { name: "5 de 5 notas" })).toBeVisible({
      timeout: 25_000,
    });
    await expect(page.getByText("2 notas de más")).toBeVisible();
  });
});

test("asks to repeat an interval by ear", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("ear.wav");
  // The root, a wrong note and both possible answers.
  writeBass(
    wav,
    [
      ...CALIBRATION,
      ...[36, 38, 43, 48].map((midi, i) => ({ at: [10, 14, 18, 22][i] ?? 0, midi })),
    ],
    60,
  );
  await open(wav, baseURL, async (page) => {
    await practise(page, "De oído: quintas y octavas");
    await expect(page.getByRole("heading", { name: "C (Do)" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Escuchá" })).toBeVisible();
    await expect(page.getByText("Desde C (Do)")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Repetila" })).toBeVisible();
    await expect(page.getByText("Tocaste D (Re)")).toBeVisible({ timeout: 6000 });
    await expect(page.getByText("¡Bien!")).toBeVisible({ timeout: 12_000 });
    await expect(page.getByText(/^(Quinta|Octava).* de C/)).toBeVisible();
  });
});

test("the tuner goes from string to string", async ({ baseURL }, info) => {
  const wav = info.outputPath("tuner.wav");
  writeBass(
    wav,
    [
      { at: 3, midi: 28.3, length: 2.5 },
      { at: 6, midi: 28, length: 2.5 },
      { at: 9, midi: 30, length: 2.5 },
    ],
    30,
  );
  await open(wav, baseURL, async (page) => {
    await page.getByRole("button", { name: "Afinador" }).click();
    await expect(page.getByText("Tocala y dejala sonar")).toBeVisible();
    await expect(page.getByText("Bajala")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("¡Afinada!")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole("heading", { name: "A (La)" })).toBeVisible();
    await expect(page.getByText("Subila")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Suena F#/Gb (Fa#/Solb)")).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("button", { name: "Afinador" })).toBeVisible();
  });
});

test("a custom tuning can have any notes and more strings", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
  await page.goto("/");
  await page.getByLabel("Afinación").selectOption("bass-4-c");
  await page.getByLabel("Afinación").selectOption("Personalizada");
  await expect(page.getByLabel("4ª cuerda")).toHaveValue("24");
  await page.getByLabel("4ª cuerda").selectOption("A (La)0");
  await page.getByLabel("Cantidad de cuerdas").selectOption("5");
  await expect(page.getByLabel("4ª cuerda")).toHaveValue("29");
  await page.reload();
  await expect(page.getByLabel("Afinación")).toHaveValue("custom");
  await page.getByRole("button", { name: "Ajustes" }).click();
  await expect(page.getByRole("button", { name: /^\d · / })).toHaveCount(5);
  await page.close();
});

test("waits for the other tab to close", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ locale: "es-AR", ...(baseURL && { baseURL }) });
  const first = await context.newPage();
  await first.goto("/");
  await expect(first.getByRole("button", { name: "Tu progreso" })).toBeEnabled();
  const second = await context.newPage();
  await second.goto("/");
  const warning = second.getByText("Bassup está abierto en otra pestaña");
  await expect(warning).toBeVisible({ timeout: 10_000 });
  await first.close();
  await expect(warning).toBeHidden();
  await expect(second.getByText("No se puede guardar")).toBeHidden();
  await context.close();
});

test("remembers the settings", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ locale: "en-US", ...(baseURL && { baseURL }) });
  await page.goto("/");
  await page.getByLabel("Tuning").selectOption("bass-4-c-drop-bb");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Language").selectOption("es");
  await page.reload();
  await expect(page.getByLabel("Afinación")).toHaveValue("bass-4-c-drop-bb");
  await page.close();
});

test("asks only for the chosen strings and notes", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ locale: "es-AR", ...(baseURL && { baseURL }) });
  await page.goto("/");
  const go = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const start = page.getByRole("button", { name: "Notas al azar", exact: true });
  await go("Ajustes");
  for (const name of ["1 · G (Sol)", "2 · D (Re)", "3 · A (La)"]) await go(name);
  await go("Volver");
  await go("Modo libre");
  await expect(start).toBeEnabled();
  await go("Volver");
  await go("Ajustes");
  await go("4 · E (Mi)");
  await page.reload();
  await expect(page.getByRole("button", { name: "Empezar" })).toBeDisabled();
  await go("Modo libre");
  await expect(start).toBeDisabled();
  await page.close();
});

test("remembers the microphone, and measures again when it hears nothing", async ({
  baseURL,
}, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("again.wav");
  writeBass(wav, CALIBRATION, 60);
  await open(wav, baseURL, async (page) => {
    const question = page.getByText("Mirá dónde está y tocala");
    const calibration = page.getByRole("heading", { name: "Tocá tres notas sueltas" });
    const stop = async () => {
      await page.getByRole("button", { name: "Terminar" }).click();
      await page.getByRole("button", { name: "Volver" }).click();
      await page.getByRole("button", { name: "Volver" }).click();
    };
    await practise(page, "Notas al azar");
    await expect(calibration).toBeVisible({ timeout: 10_000 });
    await expect(question).toBeVisible({ timeout: 15_000 });
    await stop();
    await page.reload();
    const later = await watchTexts(page);
    await practise(page, "Notas al azar");
    await expect(question).toBeVisible({ timeout: 10_000 });
    expect(await later.all()).not.toContain("Tocá tres notas");
    await stop();
    // As if the amp had been much louder that day.
    await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem("bassup.calibration") ?? "{}");
      for (const each of Object.values<{ playing: number }>(all)) each.playing *= 20;
      localStorage.setItem("bassup.calibration", JSON.stringify(all));
    });
    await practise(page, "Notas al azar");
    await expect(question).toBeVisible({ timeout: 10_000 });
    await expect(calibration).toBeVisible({ timeout: 15_000 });
    await expect(question).toBeVisible({ timeout: 15_000 });
  });
});
