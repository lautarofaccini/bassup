// Trains the network that checks each note of a recorded bass by following it (ADR 0041).
// Needs GuitarSet, as bass-examples.mjs, and before: pnpm build:wasm
// node --max-old-space-size=8000 scripts/train-bass-follow.mjs <folder> [out.json]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { findPlucks } from "../packages/audio/src/transcribe.ts";
import { hearLine } from "../packages/core/src/bass-line.ts";
import { TAKE_RATE } from "../packages/core/src/bass-notes.ts";
import { FOLLOWED_INPUTS, followNotes } from "../packages/core/src/follow-notes.ts";
import { hzToMidi } from "../packages/core/src/pitch.ts";
import { drawnBass, slowGuitar } from "./bass-sounds.mjs";
import { createNetwork, modelOf } from "./network.mjs";

const [folder, out = "packages/content/src/bass-follow.json"] = process.argv.slice(2);
if (!folder) throw new Error("The folder of GuitarSet is missing");
/** The other networks never heard this player: with the rest they are too sure. */
const PLAYER = "05";
const PHRASES = Number(process.env.PHRASES ?? 400);
const EPOCHS = 40;
const HIDDEN = 16;
const BATCH = 8;
const WASM = "target/wasm32-unknown-unknown/release/bassup_dsp.wasm";

const random = Math.random;

/** Second order: takes away what is lower, or higher, than a frequency. */
function filter(samples, hz, isHigh) {
  const turn = (2 * Math.PI * hz) / TAKE_RATE;
  const [c, alpha] = [Math.cos(turn), Math.sin(turn) / Math.SQRT2];
  const side = (isHigh ? 1 + c : 1 - c) / 2 / (1 + alpha);
  const middle = isHigh ? -2 * side : 2 * side;
  const [back, further] = [(-2 * c) / (1 + alpha), (1 - alpha) / (1 + alpha)];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  return samples.map((x) => {
    const y = side * x + middle * x1 + side * x2 - back * y1 - further * y2;
    [x2, x1, y2, y1] = [x1, x, y1, y];
    return y;
  });
}

/** Through the speaker, the room and the microphone of anyone. */
function heardThrough(samples) {
  let sound = samples;
  if (random() < 0.85) sound = filter(sound, 40 * 4 ** random(), true);
  if (random() < 0.4) sound = filter(sound, 60 * 2 ** random(), true);
  if (random() < 0.5) sound = filter(sound, 900 * 4 ** random(), false);
  const loudest = sound.reduce((most, x) => Math.max(most, Math.abs(x)), 1e-9);
  const volume = (0.1 * 3 ** random()) / loudest;
  const noise = 0.0002 * 10 ** random();
  return sound.map((x) => volume * x + noise * (random() - 0.5));
}

async function examplesOf({ samples, notes }, player, models, dsp) {
  const heard = await findPlucks(
    dsp,
    { samples, sampleRate: TAKE_RATE },
    { minHz: 35, maxHz: 420, isBass: true },
    0.003,
  );
  const plucks = heard.map(({ at, hz }) => ({ at, midi: hz === null ? null : hzToMidi(hz, 440) }));
  const lowest = Math.min(28, ...notes.map(({ midi }) => Math.round(midi)));
  const range = { lowest, highest: 70, a4Hz: 440 };
  const maybe = await hearLine(models, { samples, sampleRate: TAKE_RATE }, range);
  const followed = await followNotes(samples, maybe, plucks, 440);
  return followed.map(({ at, midi, inputs }) => ({
    player,
    inputs,
    isThere: notes.some((n) => Math.round(n.midi) === midi && Math.abs(n.at - at) < 0.06),
  }));
}

function train(examples) {
  const count = FOLLOWED_INPUTS;
  const mean = new Float64Array(count);
  const spread = new Float64Array(count);
  for (const { inputs } of examples) for (const [i, x] of inputs.entries()) mean[i] += x;
  for (let i = 0; i < count; i++) mean[i] /= examples.length;
  for (const { inputs } of examples) {
    for (const [i, x] of inputs.entries()) spread[i] += (x - mean[i]) ** 2;
  }
  for (let i = 0; i < count; i++) spread[i] = Math.sqrt(spread[i] / examples.length) || 1;

  const network = createNetwork([count, HIDDEN, 1]);
  const scaled = examples.map(({ inputs, isThere }) => ({
    inputs: inputs.map((x, i) => (x - mean[i]) / spread[i]),
    isThere,
  }));
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    const rate = 0.004 * (1 - epoch / EPOCHS) + 0.0002;
    for (const [i, { inputs, isThere }] of scaled.toSorted(() => random() - 0.5).entries()) {
      network.blame(network.ask(inputs) - (isThere ? 1 : 0));
      if (i % BATCH === BATCH - 1) network.learn(rate, BATCH);
    }
  }
  // It is asked with the inputs as they are.
  const [first] = network.layers;
  for (let j = 0; j < first.outputs; j++) {
    for (let i = 0; i < count; i++) {
      first.weights.value[j * count + i] /= spread[i];
      first.biases.value[j] -= first.weights.value[j * count + i] * mean[i];
    }
  }
  return network;
}

/** Of what it says that is there, how much is, and of what is there, how much it says. */
function check(network, examples) {
  let [right, said, there] = [0, 0, 0];
  for (const { inputs, isThere } of examples) {
    const says = network.ask(inputs) > 0.5;
    if (says) said++;
    if (isThere) there++;
    if (says && isThere) right++;
  }
  const percent = (x, all) => `${((100 * x) / Math.max(1, all)).toFixed(1)} %`;
  return `${percent(right, said)} of what it says, ${percent(right, there)} of what there is`;
}

if (isMainThread) {
  const names = readdirSync(join(folder, "ann"))
    .filter((file) => file.startsWith(PLAYER) && file.includes("solo"))
    .map((file) => file.replace(".jams", ""));
  const count = availableParallelism();
  const parts = await Promise.all(
    Array.from({ length: count }, (_, k) => {
      const worker = new Worker(new URL(import.meta.url), {
        argv: process.argv.slice(2),
        workerData: {
          names: names.filter((_name, i) => i % count === k),
          phrases: Math.ceil(PHRASES / count),
        },
      });
      return new Promise((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
    }),
  );
  const examples = parts.flat();
  const half = new Set(names.filter((_, i) => i % 2 === 0));
  const known = examples.filter(({ player }) => player === "drawn" || half.has(player));
  const unseen = examples.filter(({ player }) => player !== "drawn" && !half.has(player));
  console.log(
    `${examples.length} examples. Pieces that it did not hear: ${check(train(known), unseen)}`,
  );
  writeFileSync(out, `${JSON.stringify(modelOf(train(examples)))}\n`);
} else {
  const { names, phrases } = workerData;
  const models = JSON.parse(readFileSync("packages/content/src/bass-hearing.json", "utf8"));
  const dsp = await WebAssembly.compile(readFileSync(WASM));
  const examples = [];
  for (const name of names) {
    examples.push(...(await examplesOf(slowGuitar(folder, name, 12), name, models, dsp)));
  }
  for (let i = 0; i < phrases; i++) {
    const { samples, notes } = drawnBass();
    const heard = { samples: heardThrough(samples), notes };
    examples.push(...(await examplesOf(heard, "drawn", models, dsp)));
  }
  parentPort.postMessage(examples);
}
