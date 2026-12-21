// Spike 2: WASM in the AudioWorklet. Usage: node worklet.mjs [seconds]
import { execFileSync } from "node:child_process";
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { cli, here, micArgs, out, percentile, sequence, serve, writeWav } from "./common.mjs";

const seconds = Number(process.argv[2] ?? 30);
const busy = process.argv[3] !== "idle";
const timed = process.argv[4] !== "untimed";
const signal = sequence([22, 24, 28, 33, 38, 43, 55, 72]);
const raw = join(out, "signal.f32");
const wav = join(out, "worklet.wav");
writeFileSync(raw, Buffer.from(signal.buffer));
writeWav(wav, signal);

const server = await serve();
const browser = await chromium.launch({
  channel: "chrome",
  args: micArgs(wav, true),
  ignoreDefaultArgs: ["--mute-audio"],
});
const page = await browser.newPage();
page.on("pageerror", (e) => console.error("page:", e.message));
await page.goto(`${server.url}/audio.html`);
await page.waitForFunction(() => window.ready);

const offline = await page.evaluate(() => window.offline());
const native = execFileSync(cli, [raw], { encoding: "utf8", maxBuffer: 1e8 })
  .trim()
  .split("\n")
  .map((l) => l.split(" ").map(Number));
let maxCents = 0;
let compared = 0;
let mismatched = 0;
native.forEach(([hz, clarity], i) => {
  const other = offline.estimates[i * 4 + 1];
  if (clarity < 0.9) return;
  compared++;
  if (!other) mismatched++;
  else maxCents = Math.max(maxCents, Math.abs(1200 * Math.log2(other / hz)));
});

const live = await page.evaluate((o) => window.live(o), { seconds, timed, busy });
await browser.close();
server.close();

const { costs, before, after } = live;
const wall = (after.wall - before.wall) / 1000;
const report = {
  seconds,
  busy,
  timed,
  wasmBytes: statSync(join(here, "dsp/target/wasm32-unknown-unknown/release/spike_dsp.wasm")).size,
  native: {
    estimates: [native.length, offline.estimates.length / 4],
    compared,
    mismatched,
    maxCents,
  },
  blocks: live.blocks,
  costMs: {
    p50: percentile(costs, 50) / 1000,
    p99: percentile(costs, 99) / 1000,
    p999: percentile(costs, 99.9) / 1000,
    max: percentile(costs, 100) / 1000,
    overBudget: costs.filter((c) => c > 128000 / 48).length,
  },
  slowBlocks: costs.flatMap((c, i) =>
    c > 128000 / 48 ? [[Math.round((i * 128) / 480) / 100, c / 1000]] : [],
  ),
  // [second, ms lost in that second], only where the audio clock fell behind.
  audioLost: live.drift.flatMap((d, i) => {
    const step = d - (live.drift[i - 1] ?? 0);
    return step < -15 ? [[i, Math.round(step)]] : [];
  }),
  frameJumps: live.jumps,
  memoryGrowths: live.growths,
  audioMinusWallMs: (after.audio - before.audio - wall) * 1000,
  playbackStats: [before.stats, after.stats],
  workletGlobals: live.globals,
  mic: live.settings,
  baseLatencyMs: live.baseLatency * 1000,
  outputLatencyMs: live.outputLatency * 1000,
};
console.log(JSON.stringify(report, null, 2));
