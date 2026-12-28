import { expect, type Page, test } from "@playwright/test";
import { choose, go, openWith, practise } from "./app.ts";
import { backup, load } from "./backup.ts";
import { CALIBRATION, writeBass } from "./bass.ts";

/** What is known is asked from memory from the start. */
async function practiseKnown(page: Page, id: string, discipline: string, name: string) {
  await load(page, backup({ [id]: 10 }, 8, [id]));
  await practise(page, discipline, name);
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

test("practice accepts the right note and corrects the wrong ones", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("scale.wav");
  // Every natural note from E1 to G2.
  const naturals = [28, 29, 31, 33, 35, 36, 38, 40, 41, 43];
  const notes = naturals.map((midi, i) => ({ at: 8 + 1.6 * i, midi }));
  writeBass(wav, [...CALIBRATION, ...notes], 25);
  await openWith(
    wav,
    baseURL,
    async (page) => {
      await practise(page, "Mástil", "Notas al azar");
      await expect(page.getByText("¡Bien!")).toBeVisible({ timeout: 45_000 });
      await expect(page.getByText(/Tocaste [A-G] \(/)).toBeVisible({ timeout: 20_000 });
      // Without a neck to look at, it goes on by ear.
      await expect(page.getByRole("button", { name: "Cámara: Buscando el mástil" })).toBeVisible();
      await page.getByRole("button", { name: "Terminar" }).click();
      await expect(page.getByRole("heading", { name: /\d+ de \d+ a la primera/ })).toBeVisible();
    },
    true,
  );
});

test("the route goes on without muting, and a ringing string does not answer", async ({
  baseURL,
}, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("route.wav");
  // C on the E string, ringing for 4 s. It is also on the A string, asked next.
  const fast = [36, 48, 48].map((midi, i) => ({ at: 14 + 0.6 * i, midi, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, { at: 9, midi: 36, length: 4 }, ...fast], 60);
  await openWith(wav, baseURL, async (page) => {
    const { all, shows } = await watchTexts(page);
    await practise(page, "Mástil", "Una nota por todo el mástil");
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
  // C major: each half with help, both in a row, up and down from memory with a wrong third,
  // and that half again, also from memory.
  const up = [36, 38, 40, 41, 43, 45, 47, 48];
  const [low, high] = [up.slice(0, 4), up.slice(4)];
  const down = up.toReversed().slice(1);
  let at = 9;
  const notes = [low, high, up, [36, 38, 39, ...up.slice(2), ...down], low, low].flatMap(
    (series) => {
      const start = at;
      // The mistakes stay a while on the screen.
      at += 0.5 * series.length + 4;
      return series.map((midi, i) => ({ at: start + 0.5 * i, midi, length: 0.55 }));
    },
  );
  writeBass(wav, [...CALIBRATION, ...notes], 75);
  await openWith(wav, baseURL, async (page) => {
    const { all, shows } = await watchTexts(page);
    await practise(page, "Escalas", "Escala mayor");
    await expect(page.getByText("Escala mayor de C (Do)")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("De memoria")).toBeVisible({ timeout: 40_000 });
    await shows("B (Si)");
    await expect.poll(all, { timeout: 30_000 }).toContain("Tocaste D#/Eb (Re#/Mib)");
    await expect(page.getByRole("heading", { name: "b7" })).toHaveCount(0);
    await expect(page.getByText("Escala mayor de F (Fa)")).toBeVisible({ timeout: 40_000 });
    // A busy computer may lose the sound of a note, and then it does not count.
    await expect(page.getByRole("img", { name: /14 de 15|13 de 14/ })).toBeVisible();
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText(/^Escala mayor: \d+ \(\d\/\d\)$/)).toBeVisible();
    await page.reload();
    await practise(page, "Escalas", "Escala mayor");
    await expect(page.getByText("Escala mayor de F (Fa)")).toBeVisible({ timeout: 30_000 });
  });
});

test("a question of theory is played before asking for it", async ({ baseURL }, info) => {
  const wav = info.outputPath("theory.wav");
  // G, G again from memory, E, E again, and the G of before.
  const notes = [43, 43, 28, 28, 43].map((midi, i) => ({ at: 10 + 3 * i, midi, length: 1 }));
  writeBass(wav, [...CALIBRATION, ...notes], 60);
  await openWith(wav, baseURL, async (page) => {
    await practise(page, "Teoría", "¿Cuál es la quinta?");
    const fifth = page.getByText("Quinta justa de C (Do)");
    const [shown, asked] = [
      page.getByText("Mirá dónde está y tocala"),
      page.getByText("De memoria"),
    ];
    await expect(fifth).toBeVisible({ timeout: 15_000 });
    await expect(shown).toBeVisible();
    await expect(asked).toBeVisible({ timeout: 10_000 });
    await expect(fifth).toBeVisible();
    await expect(fifth).toBeHidden({ timeout: 10_000 });
    await expect(shown).toBeVisible();
    // The first one comes back, and only now it counts.
    await expect(fifth).toBeVisible({ timeout: 15_000 });
    await expect(asked).toBeVisible();
    await expect(page.getByRole("img", { name: "1 de 1 a la primera" })).toBeVisible({
      timeout: 15_000,
    });
  });
});

test("practice shows the answer and then waits when nobody plays", async ({ baseURL }, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("silence.wav");
  writeBass(wav, CALIBRATION, 90);
  await openWith(wav, baseURL, async (page) => {
    await practiseKnown(page, "open-strings", "Mástil", "Cuerdas al aire");
    await expect(page.getByText("Está acá. Tocala para seguir.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("img", { name: /Traste|Al aire/ })).toBeVisible();
    // Three questions in silence, and it stays there.
    await page.waitForTimeout(40_000);
    await expect(page.getByRole("heading", { name: "En pausa" })).toBeHidden();
    const text = await page.locator(".where").innerText();
    await page.waitForTimeout(10_000);
    expect(await page.locator(".where").innerText()).toBe(text);
  });
});

test("a note that was never asked is shown, also in a passed exercise", async ({
  baseURL,
}, info) => {
  const wav = info.outputPath("silence.wav");
  writeBass(wav, CALIBRATION, 40);
  await openWith(wav, baseURL, async (page) => {
    // Only the open string.
    await load(page, backup({ random: 10 }, 8));
    await practise(page, "Mástil", "Notas al azar");
    await expect(page.getByText("Mirá dónde está y tocala")).toBeVisible({ timeout: 25_000 });
  });
});

test("skips from the bass, and only the hand pauses", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("gestures.wav");
  // As slow as in a recording.
  const three = (at: number, midi: number) =>
    [0, 0.45, 0.9].map((later) => ({ at: at + later, midi, length: 0.44 }));
  const open = Array.from({ length: 12 }, (_, i) => ({ at: 21 + i, midi: 33, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, ...three(9, 28), ...three(15, 43), ...open], 60);
  await openWith(wav, baseURL, async (page) => {
    await practiseKnown(page, "one-note", "Mástil", "Una nota por todo el mástil");
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible({ timeout: 30_000 });
    const paused = page.getByRole("heading", { name: "En pausa" });
    // The lowest string is only a note.
    await expect(page.getByText("2ª cuerda: D (Re)")).toBeVisible({ timeout: 20_000 });
    await expect(paused).toBeHidden();
    await expect(page.getByRole("img", { name: "0 de 1 a la primera" })).toBeVisible();
    await page.getByRole("button", { name: "Pausa" }).click();
    await expect(paused).toBeVisible();
    // The bass goes on, and the pause too.
    await page.waitForTimeout(8000);
    await expect(paused).toBeVisible();
    await page.getByText("Tocá acá para seguir.").click();
    await expect(page.getByText("2ª cuerda: D (Re)")).toBeVisible({ timeout: 1000 });
  });
});

test("a root heard an octave away does not lock the exercise", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("octave.wav");
  // C is asked on the lowest string, and it sounds an octave above. Then, its octave.
  const notes = [48, 48].map((midi, i) => ({ at: 10 + 2 * i, midi, length: 0.8 }));
  writeBass(wav, [...CALIBRATION, ...notes], 60);
  await openWith(wav, baseURL, async (page) => {
    const { shows } = await watchTexts(page);
    await practise(page, "Intervalos", "Octavas");
    await expect(page.getByText("Octava de C (Do)")).toBeVisible({ timeout: 15_000 });
    await shows("2ª");
    await expect(page.getByText("Octava de C (Do)")).toBeVisible();
    await shows("¡Bien!");
  });
});

test("a string that rings does not answer for another one", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("rings.wav");
  // The same C on two strings: a long one, and later the other.
  writeBass(wav, [...CALIBRATION, { at: 10, midi: 36, length: 7 }, { at: 19, midi: 36 }], 60);
  await openWith(wav, baseURL, async (page) => {
    await practise(page, "Mástil", "Una nota por todo el mástil");
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(5000);
    await expect(page.getByText("3ª cuerda: A (La)")).toBeVisible();
    await expect(page.getByText("2ª cuerda: D (Re)")).toBeVisible({ timeout: 10_000 });
  });
});

test("the camera can be hidden and turned off, and comes back after leaving", async ({
  baseURL,
}, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("camera.wav");
  writeBass(wav, CALIBRATION, 60);
  await openWith(
    wav,
    baseURL,
    async (page) => {
      await practise(page, "Mástil", "Una nota por todo el mástil");
      const view = page.locator(".view-button");
      await expect(view).toHaveAttribute("title", "Cámara: Buscando el mástil", {
        timeout: 40_000,
      });
      const leave = (hidden: boolean) =>
        page.evaluate((now) => {
          Object.defineProperty(document, "hidden", { configurable: true, value: now });
          document.dispatchEvent(new Event("visibilitychange"));
        }, hidden);
      const state = () =>
        page.evaluate(() => {
          const video = document.querySelector("video");
          const [track] = (video?.srcObject as MediaStream | null)?.getVideoTracks() ?? [];
          return track?.readyState;
        });
      expect(await state()).toBe("live");
      await leave(true);
      expect(await state()).toBe("ended");
      await expect(page.getByRole("heading", { name: "En pausa" })).toBeVisible();
      await leave(false);
      await expect.poll(state).toBe("live");
      const time = () => page.evaluate(() => document.querySelector("video")?.currentTime ?? 0);
      const before = await time();
      await expect.poll(time).not.toBe(before);

      // It goes on looking while its picture is hidden: a browser would pause it.
      const video = await page.locator("video").elementHandle();
      await page.getByRole("button", { name: "Esconder la cámara" }).click();
      await expect(view).toBeHidden();
      const hidden = () => video?.evaluate((each) => (each as HTMLVideoElement).currentTime);
      await page.waitForTimeout(500);
      const then = await hidden();
      await expect.poll(hidden).not.toBe(then);
      await page.getByRole("button", { name: "Cámara: Buscando el mástil" }).click();
      await page.getByRole("button", { name: "Apagar la cámara" }).click();
      await expect(page.locator(".camera-corner")).toBeHidden();
    },
    true,
  );
});

test("says the question and then listens", async ({ baseURL }, info) => {
  test.setTimeout(60_000);
  const wav = info.outputPath("voice.wav");
  writeBass(wav, [...CALIBRATION, { at: 11, midi: 36 }], 60);
  await openWith(wav, baseURL, async (page) => {
    await page.evaluate(() => {
      const said: string[] = [];
      Object.assign(window, { said });
      speechSynthesis.speak = (utterance) => {
        said.push(utterance.text);
        setTimeout(() => utterance.dispatchEvent(new Event("end")), 800);
      };
    });
    await go(page, "Mi equipo");
    await page.getByRole("switch", { name: "Decir las consignas en voz alta" }).click();
    await expect(
      page.getByRole("switch", { name: "Decir las consignas en voz alta", checked: true }),
    ).toBeVisible();
    await practise(page, "Mástil", "Una nota por todo el mástil");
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
  await openWith(wav, baseURL, async (page) => {
    await practise(page, "Tempo y ritmo", "Pulso en una nota");
    // Who never played it sees how it goes, and then decides when to start.
    await expect(page.getByText("Mirá y escuchá")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByLabel("BPM")).toHaveValue("60", { timeout: 15_000 });
    await expect(page.locator(".beats .on")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: /¡(Perfecta|Bien)!/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("img", { name: "1 de 3 para subir" })).toBeVisible();
    await page.getByRole("button", { name: "Más rápido" }).click();
    await expect(page.getByLabel("BPM")).toHaveValue("65");
    await page.getByRole("button", { name: "Terminar" }).click();
    await expect(page.getByText("1 de 1 series bien tocadas")).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("heading", { name: "Camino" })).toBeVisible();
    await page.getByRole("button", { name: "Lo que sé" }).click();
    await expect(page.getByText("Pulso en una nota: 60 bpm")).toBeVisible();
    // What was played before does not stop it from starting again.
    await page.getByRole("button", { name: "Volver" }).click();
    await page.getByRole("button", { name: "Practicar: Pulso en una nota" }).click();
    await expect(page.getByLabel("BPM")).toHaveValue("60", { timeout: 15_000 });
  });
});

for (const [name, notes, expected] of [
  [
    "one pluck and a hammer-on",
    (at: number) => [{ at, midi: 33, length: 1.1, hammer: 35, hammerAt: 0.75 }],
    /¡(Perfecta|Bien)!/,
  ],
  [
    "two plucks",
    // Without a silence between them.
    (at: number) => [
      { at, midi: 33, length: 0.7 },
      { at: at + 0.75, midi: 35, length: 0.35 },
    ],
    /4 notas sin ligar/,
  ],
] as const) {
  test(`the exercise of hammer-ons hears ${name}`, async ({ baseURL }, info) => {
    test.setTimeout(120_000);
    const wav = info.outputPath("hammer.wav");
    const played = Array.from({ length: 50 }, (_, i) => notes(9.1 + 1.5 * i)).flat();
    writeBass(wav, [...CALIBRATION, ...played], 90);
    await openWith(wav, baseURL, async (page) => {
      const { shows } = await watchTexts(page);
      await practise(page, "Técnica", "Hammer-on");
      await page.getByLabel("BPM").fill("40");
      await page.getByLabel("BPM").press("Enter");
      await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({
        timeout: 25_000,
      });
      await expect(page.locator(".stage").getByText(expected)).toBeVisible({ timeout: 40_000 });
      await shows("Hammer-on");
    });
  });
}

test("tells the notes that are softer than the rest", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("volume.wav");
  // At 60 BPM, in eighth notes: one of every four is almost lost.
  const notes = Array.from({ length: 120 }, (_, i) => ({
    at: 9.1 + i / 2,
    midi: 36,
    length: 0.4,
    volume: i % 4 === 3 ? 0.05 : 0.2,
  }));
  writeBass(wav, [...CALIBRATION, ...notes], 80);
  await openWith(wav, baseURL, async (page) => {
    await practise(page, "Técnica", "Volumen parejo");
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator(".stage").getByText("2 notas más flojas que el resto")).toBeVisible({
      timeout: 40_000,
    });
  });
});

test("counts what is played during the rests", async ({ baseURL }, info) => {
  test.setTimeout(120_000);
  const wav = info.outputPath("rests.wav");
  // On every beat, also on the two rests between the notes of the figure.
  const notes = Array.from({ length: 60 }, (_, i) => ({ at: 9.1 + i, midi: 36, length: 0.6 }));
  writeBass(wav, [...CALIBRATION, ...notes], 80);
  await openWith(wav, baseURL, async (page) => {
    await practise(page, "Tempo y ritmo", "Negras y silencios");
    // The example shows how long each note rings.
    await expect(page.locator(".stage.example .series li")).toHaveCount(8, { timeout: 15_000 });
    // It counts a bar first.
    await expect(page.getByRole("heading", { name: "Silencio" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Tu turno" })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".series li")).toHaveCount(8);
    await expect(page.getByText("Apagá la cuerda en los silencios")).toBeVisible({
      timeout: 15_000,
    });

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
  await openWith(wav, baseURL, async (page) => {
    await practise(page, "Oído", "De oído: quintas y octavas");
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
  await openWith(wav, baseURL, async (page) => {
    await page.getByRole("button", { name: "Afinador" }).click();
    await expect(page.getByText("Tocala y dejala sonar")).toBeVisible();
    await expect(page.getByText("Bajala")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("¡Afinada!")).toBeVisible({ timeout: 10_000 });
    // It goes on listening to the same string until another one sounds.
    await expect(page.getByText("Sigue la 3ª cuerda")).toBeVisible();
    await expect(page.getByRole("heading", { name: "E (Mi)" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "A (La)" })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Subila")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Suena F#/Gb (Fa#/Solb)")).toBeVisible();
    await page.getByRole("button", { name: "Volver" }).click();
    await expect(page.getByRole("button", { name: "Afinador" })).toBeVisible();
  });
});

test("a custom tuning can have any notes and more strings", async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    locale: "es-AR",
    ...(baseURL && { baseURL }),
  });
  await page.goto("/");
  await go(page, "Mi equipo");
  await page.getByLabel("Afinación").selectOption("bass-4-c");
  await page.getByLabel("Afinación").selectOption("Personalizada");
  await expect(page.getByLabel("4ª cuerda")).toHaveValue("24");
  await page.getByLabel("4ª cuerda").selectOption("A (La)0");
  await page.getByLabel("Cantidad de cuerdas").selectOption("5");
  await expect(page.getByLabel("4ª cuerda")).toHaveValue("29");
  await page.reload();
  await go(page, "Mi equipo");
  await expect(page.getByLabel("Afinación")).toHaveValue("custom");
  await page.getByRole("button", { name: "Más opciones" }).click();
  await expect(page.getByRole("button", { name: /^\d · / })).toHaveCount(5);
  await page.close();
});

test("waits for the other tab to close", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    locale: "es-AR",
    ...(baseURL && { baseURL }),
  });
  const first = await context.newPage();
  await first.goto("/");
  await expect(first.getByRole("button", { name: "Empezar" })).toBeEnabled();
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
  const page = await browser.newPage({
    locale: "en-US",
    ...(baseURL && { baseURL }),
  });
  await page.goto("/");
  await page.getByRole("button", { name: "My gear" }).click();
  await page.getByLabel("Tuning").selectOption("bass-4-c-drop-bb");
  await page.getByText("More options").click();
  await page.getByLabel("Language").selectOption("es");
  await page.reload();
  await go(page, "Mi equipo");
  await expect(page.getByLabel("Afinación")).toHaveValue("bass-4-c-drop-bb");
  await page.close();
});

test("asks only for the chosen strings and notes", async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    locale: "es-AR",
    ...(baseURL && { baseURL }),
  });
  await page.goto("/");
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const start = page.getByRole("button", { name: "Practicar: Notas al azar", exact: true });
  await go(page, "Mi equipo");
  await page.getByRole("button", { name: "Más opciones" }).click();
  for (const name of ["1 · G (Sol)", "2 · D (Re)", "3 · A (La)"]) await press(name);
  await press("Volver");
  await choose(page, "Mástil", "Notas al azar");
  await expect(start).toBeEnabled();
  await go(page, "Mi equipo");
  await page.getByRole("button", { name: "Más opciones" }).click();
  await press("4 · E (Mi)");
  await page.reload();
  await expect(page.getByRole("button", { name: "Empezar" })).toBeDisabled();
  await choose(page, "Mástil", "Notas al azar");
  await expect(start).toBeDisabled();
  await page.close();
});

test("remembers the microphone, and measures again when it hears nothing", async ({
  baseURL,
}, info) => {
  test.setTimeout(90_000);
  const wav = info.outputPath("again.wav");
  writeBass(wav, CALIBRATION, 60);
  await openWith(wav, baseURL, async (page) => {
    const question = page.getByText("Mirá dónde está y tocala");
    const calibration = page.getByRole("heading", { name: "Tocá tres notas" });
    const stop = async () => {
      await page.getByRole("button", { name: "Terminar" }).click();
      await page.getByRole("button", { name: "Volver" }).click();
    };
    await practise(page, "Mástil", "Notas al azar");
    await expect(calibration).toBeVisible({ timeout: 10_000 });
    await expect(question).toBeVisible({ timeout: 15_000 });
    await stop();
    await page.reload();
    const later = await watchTexts(page);
    await practise(page, "Mástil", "Notas al azar");
    await expect(question).toBeVisible({ timeout: 10_000 });
    expect(await later.all()).not.toContain("Tocá tres notas");
    await stop();
    // As if the amp had been much louder that day.
    await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem("bassup.calibration") ?? "{}");
      for (const each of Object.values<{ playing: number }>(all)) each.playing *= 20;
      localStorage.setItem("bassup.calibration", JSON.stringify(all));
    });
    await practise(page, "Mástil", "Notas al azar");
    await expect(question).toBeVisible({ timeout: 10_000 });
    await expect(calibration).toBeVisible({ timeout: 15_000 });
    await expect(question).toBeVisible({ timeout: 15_000 });
  });
});
