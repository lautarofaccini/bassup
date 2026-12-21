// Spike 5: known WAV through Chrome's fake microphone. Usage: node fake-mic.mjs [runs] [parallel]
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { hzToMidi, micArgs, out, sequence, serve, writeWav } from "./common.mjs";

const runs = Number(process.argv[2] ?? 20);
const parallel = Number(process.argv[3] ?? 2);
const expected = [28, 24, 33, 22, 38, 43];
const wav = join(out, "fake-mic.wav");
writeWav(wav, sequence(expected));

/** One note per stretch of 3 stable, clear estimates; silence rearms it. */
function notes(estimates) {
  const found = [];
  let last = null;
  let stable = 0;
  let armed = true;
  for (let i = 0; i < estimates.length; i += 4) {
    const [hz, clarity, rms] = estimates.slice(i + 1, i + 4);
    if (rms < 0.005) {
      armed = true;
      stable = 0;
      last = null;
      continue;
    }
    const midi = clarity > 0.9 && hz > 0 ? Math.round(hzToMidi(hz)) : null;
    stable = midi !== null && midi === last ? stable + 1 : 1;
    last = midi;
    if (armed && midi !== null && stable === 3) {
      found.push(midi);
      armed = false;
    }
  }
  return found;
}

const server = await serve();
async function run() {
  const browser = await chromium.launch({ channel: "chrome", args: micArgs(wav, false) });
  try {
    const page = await browser.newPage();
    await page.goto(`${server.url}/audio.html`);
    await page.waitForFunction(() => window.ready);
    const live = await page.evaluate((o) => window.live(o), {
      seconds: 8,
      timed: false,
      busy: false,
    });
    return notes(live.estimates).join(" ");
  } finally {
    await browser.close();
  }
}

const results = [];
let pending = runs;
await Promise.all(
  Array.from({ length: parallel }, async () => {
    while (pending-- > 0) results.push(await run());
  }),
);
server.close();
const ok = results.filter((r) => r === expected.join(" ")).length;
console.log(`expected: ${expected.join(" ")}`);
for (const r of new Set(results)) console.log(`${results.filter((x) => x === r).length}x ${r}`);
console.log(`${ok}/${runs}`);
if (ok !== runs) process.exitCode = 1;
