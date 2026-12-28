import { type Browser, chromium, expect, type Page } from "@playwright/test";
import { saveInDownloads } from "./bass.ts";
import { returning } from "./returning.ts";

/** A microphone that hears what the test plays, when it plays it. */
export async function withPlucks(page: Page) {
  await page.addInitScript(() => {
    let context: AudioContext;
    let out: MediaStreamAudioDestinationNode;
    let ringing: GainNode | undefined;
    navigator.mediaDevices.getUserMedia = async () => {
      if (!context) {
        context = new AudioContext({ sampleRate: 48_000 });
        out = context.createMediaStreamDestination();
        // Without any sound, the stream may stop.
        const still = new ConstantSourceNode(context, { offset: 1e-5 });
        still.connect(out);
        still.start();
      }
      return out.stream;
    };
    /** With `lost` its first harmonic fades at once, as with the microphone of a phone. */
    const pluck = (midi: number, lost = false) => {
      const now = context.currentTime;
      ringing?.gain.cancelScheduledValues(now);
      ringing?.gain.setTargetAtTime(0, now, 0.01);
      const string = new GainNode(context, { gain: 0.2 });
      // It fades as a string does: a pluck is louder than what rings.
      string.gain.setTargetAtTime(0, now + 0.05, 0.9);
      string.connect(out);
      ringing = string;
      const hz = 440 * 2 ** ((midi - 69) / 12);
      for (let k = 1; k <= 8; k++) {
        const isLost = lost && k % 2 === 1;
        const level = new GainNode(context, { gain: 1 / k });
        level.gain.setTargetAtTime(isLost ? 0 : 1 / k ** 1.5, now + 0.15, isLost ? 0.05 : 0.4);
        const wave = new OscillatorNode(context, { frequency: k * hz });
        wave.connect(level).connect(string);
        wave.start(now);
        wave.stop(now + 3);
      }
    };
    Object.assign(window, { pluck });
  });
  return (midi: number, lost = false) =>
    page.evaluate(
      ([note, isLost]) =>
        (window as unknown as { pluck: (midi: number, lost: boolean) => void }).pluck(note, isLost),
      [midi, lost] as const,
    );
}

/** What the app needs to hear before it starts asking. */
export async function calibrate(page: Page, pluck: (midi: number) => Promise<void>) {
  await expect(page.getByRole("heading", { name: "Tocá tres notas" })).toBeVisible({
    timeout: 15_000,
  });
  for (let i = 0; i < 3; i++) {
    await pluck(33);
    await page.waitForTimeout(1200);
  }
}

/** Starts the practice of the day with what the app chooses, or with some exercises. */
export async function startDay(page: Page, names: readonly string[] = []) {
  await page.getByRole("button", { name: /^Empezar: / }).click();
  await expect(page.getByRole("heading", { name: "¿Qué practicás hoy?" })).toBeVisible();
  for (const name of names) await page.locator(".tested .open", { hasText: name }).first().click();
  await page.getByRole("button", { name: /^Empezar: / }).click();
}

export type Place = "Hoy" | "Camino" | "Tocar" | "Mi equipo";

export const go = (page: Page, place: Place) =>
  page.getByRole("button", { name: place, exact: true }).click();

/** Chooses an exercise of a discipline, without starting it. */
export async function choose(page: Page, discipline: string, name: string) {
  await go(page, "Camino");
  const closed = page.locator(".closed", { hasText: discipline });
  if (await closed.isVisible()) await closed.click();
  await page
    .locator(".opened")
    .getByRole("button", { name: `${name}: ` })
    .first()
    .click();
  await expect(page.locator(".chosen-step")).toContainText(name);
}

/** Starts an exercise that has no end. */
export async function practise(page: Page, discipline: string, name: string) {
  await choose(page, discipline, name);
  await page.getByRole("button", { name: `Practicar: ${name}`, exact: true }).click();
  // The first time, its concept is explained.
  await page.locator(".teaching, .stage").first().waitFor();
  const start = page.getByRole("button", { name: "Empezar" });
  if (await start.isVisible()) await start.click();
}

/** Turns the microphone off in the gear. */
export async function withoutMicrophone(page: Page) {
  await go(page, "Mi equipo");
  await page.getByRole("switch", { name: "Micrófono" }).click();
  await go(page, "Hoy");
}

/** Opens the app with a recording as microphone. */
export async function openWith(
  wav: string,
  baseURL: string | undefined,
  run: (page: Page) => Promise<void>,
  camera = false,
  instrument: "bass" | "guitar" = "bass",
) {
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
    const page = await browser.newPage({
      locale: "es-AR",
      storageState: returning(baseURL, camera, instrument),
      ...(baseURL && { baseURL }),
    });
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

/** Usual windows of a computer, with the bars of the browser and of the system. */
const WINDOWS = [
  { width: 1279, height: 650 },
  { width: 1366, height: 650 },
  { width: 1536, height: 730 },
  { width: 1920, height: 960 },
  { width: 1024, height: 600 },
];

/** Nobody has to scroll on a computer: neither the page nor a part of it. */
export async function fits(page: Page, name: string) {
  const before = page.viewportSize();
  for (const size of WINDOWS) {
    await page.setViewportSize(size);
    const hidden = () =>
      page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("main, main *")].flatMap((each) => {
          const { overflowY } = getComputedStyle(each);
          const isPage = each === document.documentElement;
          if (!isPage && overflowY !== "auto" && overflowY !== "scroll") return [];
          const more = each.scrollHeight - each.clientHeight;
          return more > 1
            ? [`${isPage ? "page" : each.className || each.tagName}: ${more} px`]
            : [];
        }),
      );
    await expect
      .soft(
        async () => expect(await hidden()).toEqual([]),
        `${name} in ${size.width}x${size.height}`,
      )
      .toPass({ timeout: 10_000 });
  }
  if (before) await page.setViewportSize(before);
}
