// Trains the network that tells the notes of a guitar apart (ADR 0038).
// Needs GuitarSet (https://zenodo.org/records/3371780): its annotations in <folder>/ann and the
// recordings of the microphone in <folder>/mic. First: cargo build --release -p bassup-dsp-cli
// node scripts/train-hearing.mjs <folder> [out.json]
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { HEARING_INPUTS, hearingInputs, levelsOf } from "../packages/core/src/heard-notes.ts";
import { HIGHEST_HEARD, LOWEST_HEARD, spectrumOf } from "../packages/core/src/spectrum.ts";

const [folder, out = "packages/content/src/hearing.json"] = process.argv.slice(2);
if (!folder) throw new Error("The folder of GuitarSet is missing");
/** Nobody hears this player until the end. */
const UNSEEN = "05";
const EPOCHS = Number(process.env.EPOCHS ?? 20);
const HIDDEN = [48, 24];
const BATCH = 8;
/** Notes that are asked. */
const [LOWEST, HIGHEST] = [35, 88];
const PITCHES = HIGHEST_HEARD - LOWEST_HEARD + 1;

function readWav(file) {
  const bytes = readFileSync(file);
  let format;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = bytes.toString("latin1", at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    if (id === "fmt ") {
      format = { rate: bytes.readUInt32LE(at + 12), size: bytes.readUInt16LE(at + 22) / 8 };
    }
    if (id === "data") {
      const count = Math.floor(Math.min(length, bytes.length - at - 8) / format.size);
      const samples = Float32Array.from(
        { length: count },
        (_, i) =>
          bytes.readIntLE(at + 8 + i * format.size, format.size) / 2 ** (8 * format.size - 1),
      );
      return { samples, sampleRate: format.rate };
    }
    at += 8 + length + (length & 1);
  }
  throw new Error(file);
}

const notesOf = (file) =>
  JSON.parse(readFileSync(file, "utf8"))
    .annotations.filter(({ namespace }) => namespace === "note_midi")
    .flatMap(({ data }) =>
      data.map(({ time, duration, value }) => ({ at: time, end: time + duration, midi: value })),
    );

/** What sounds around each pluck that the detector notices, also played in another tuning. */
function examplesOf(name) {
  const wav = join(folder, "mic", `${name}_mic.wav`);
  const notes = notesOf(join(folder, "ann", `${name}.jams`));
  const events = execFileSync("target/release/bassup-dsp", ["events", "E2", "D6", "0.005", wav], {
    encoding: "utf8",
  });
  const { samples, sampleRate } = readWav(wav);
  const examples = [];
  let last = Number.NEGATIVE_INFINITY;
  for (const at of JSON.parse(events).attacks) {
    if (at - last < 0.1) continue;
    last = at;
    const starting = notes.filter((note) => note.at > at - 0.04 && note.at < at + 0.1);
    const following = notes.filter((note) => note.at >= at + 0.1).map((note) => note.at);
    const next = Math.min(Number.MAX_SAFE_INTEGER, ...following) - 0.02;
    if (next < at + 0.17) continue;
    const from = at + 0.05 + 0.15 * Math.random();
    const to = Math.min(from + 0.35, next);
    /** Notes that sound most of the time are there; the shortest ones, nobody knows. */
    const sounding = (end) => {
      const parts = notes
        .filter((note) => note.at < at + 0.1 && note.end > at + 0.04)
        .map(({ at: start, end: stop, midi }) => {
          const covered = Math.min(stop, end) - Math.max(start, at + 0.04);
          return { midi, part: covered / (end - at - 0.04) };
        });
      return {
        sounds: parts.filter(({ part }) => part > 0.6).map(({ midi }) => midi),
        unknown: parts.filter(({ part }) => part > 0.1 && part <= 0.6).map(({ midi }) => midi),
      };
    };
    for (const shift of [0, Math.floor(9 * Math.random()) - 5]) {
      const lower = ({ sounds, unknown }) => ({
        sounds: sounds.map((midi) => midi - shift),
        unknown: unknown.map((midi) => midi - shift),
      });
      const spectrum = (start, end) =>
        spectrumOf(
          samples.subarray(Math.max(0, start * sampleRate), Math.max(0, end * sampleRate)),
          sampleRate,
          440 * 2 ** (shift / 12),
        );
      examples.push({
        shift,
        started: starting.map(({ midi }) => midi - shift),
        before: spectrum(at - 0.17, at - 0.02),
        short: {
          after: spectrum(at + 0.04, Math.min(at + 0.19, next)),
          ...lower(sounding(at + 0.19)),
        },
        long: to >= from + 0.2 ? { after: spectrum(from, to), ...lower(sounding(to)) } : null,
      });
    }
  }
  return examples;
}

/** Plucks of drawn strings in a perfect silence, as a cable with a noise gate gives. */
const DRAWN = 4000;
const DRAWN_RATE = 16_000;

/** Strings that start one after another, with any tone, as a picked chord or a tune. */
function draw() {
  const count = 1 + Math.floor(6 * Math.random());
  const lowest = 38 + Math.floor(20 * Math.random());
  const apart = 0.35 + 0.4 * Math.random();
  const tone = 0.6 + 1.2 * Math.random();
  const decay = 1 + 2 * Math.random();
  let midi = lowest;
  const strings = Array.from({ length: count }, (_, i) => {
    if (i > 0) midi += 3 + Math.floor(5 * Math.random());
    return { midi, at: 0.2 + i * apart, volume: 0.6 + 0.6 * Math.random() };
  }).filter((string) => string.midi <= HIGHEST);
  const samples = new Float32Array((0.8 + count * apart) * DRAWN_RATE);
  for (const string of strings) {
    const start = Math.round(string.at * DRAWN_RATE);
    for (let k = 1; k <= 10; k++) {
      const turn = (2 * Math.PI * k * 440 * 2 ** ((string.midi - 69) / 12)) / DRAWN_RATE;
      if (turn > Math.PI) break;
      const loud = (string.volume * (0.7 + 0.6 * Math.random())) / k ** tone;
      const fade = Math.exp(-(1 + 0.25 * k) / decay / DRAWN_RATE);
      let now = loud;
      for (let i = start; i < samples.length; i++) {
        samples[i] += now * Math.sin(turn * (i - start));
        now *= fade;
      }
    }
  }
  const { midi: started, at } = strings[Math.floor(strings.length * Math.random())];
  const ringing = strings.filter((string) => string.at <= at).map((string) => string.midi);
  const spectrum = (from, to) =>
    spectrumOf(samples.subarray((at + from) * DRAWN_RATE, (at + to) * DRAWN_RATE), DRAWN_RATE, 440);
  return {
    shift: 0,
    isDrawn: true,
    started: [started],
    before: spectrum(-0.17, -0.02),
    short: { after: spectrum(0.04, 0.19), sounds: ringing, unknown: [] },
    long: null,
  };
}

/** Another microphone, another room: less bass, another tone and some noise. */
function disguise() {
  const hz = Array.from({ length: PITCHES }, (_, i) => 440 * 2 ** ((i + LOWEST_HEARD - 69) / 12));
  const cut = Math.random() < 0.6 ? 80 * 2 ** (2.3 * Math.random()) : null;
  const tilt = (8 * Math.random() - 4) / 20;
  const gains = hz.map((each) => {
    const ratio = cut === null ? null : (each / cut) ** 2;
    return (
      (ratio === null ? 1 : ratio / Math.sqrt(1 + ratio ** 2)) *
      10 ** (tilt * Math.log2(each / 500))
    );
  });
  return { gains, noise: 10 ** (2.2 * Math.random() - 4) };
}

function levels({ before }, { after }, { gains, noise }) {
  const [now, old] = [after, before].map((each) => each.map((x, i) => x * (gains?.[i] ?? 1)));
  const loudest = Math.max(...now);
  const dirty = (x) => (noise ? Math.hypot(x, noise * loudest * (0.4 + Math.random())) : x);
  return [levelsOf(old.map(dirty), loudest), levelsOf(now.map(dirty), loudest)];
}

const isIn = (list, midi) => list.some((each) => Math.abs(each - midi) <= 0.5);
/** A bend is between two notes: neither is wrong. */
const isNear = (list, midi) => list.some((each) => Math.abs(each - midi) < 0.8);

const sizes = [HEARING_INPUTS, ...HIDDEN, 2];
const random = () => Math.random() + Math.random() + Math.random() - 1.5;
const layers = sizes.slice(1).map((outputs, k) => {
  const inputs = sizes[k];
  const make = (length, value) => {
    const values = Float32Array.from({ length }, value);
    const zeros = () => new Float32Array(length);
    return { values, slope: zeros(), mean: zeros(), square: zeros() };
  };
  return {
    inputs,
    outputs,
    weights: make(inputs * outputs, () => 2 * random() * Math.sqrt(1 / inputs)),
    biases: make(outputs, () => 0),
  };
});
const values = sizes.map((size) => new Float32Array(size));
const errors = sizes.map((size) => new Float32Array(size));

function forward() {
  for (const [k, { inputs, outputs, weights, biases }] of layers.entries()) {
    for (let j = 0; j < outputs; j++) {
      let sum = biases.values[j];
      for (let i = 0; i < inputs; i++) sum += weights.values[j * inputs + i] * values[k][i];
      const isLast = k === layers.length - 1;
      values[k + 1][j] = isLast ? 1 / (1 + Math.exp(-sum)) : sum > 0 ? sum : 0.01 * sum;
    }
  }
  return values.at(-1);
}

function backward() {
  for (let k = layers.length - 1; k >= 0; k--) {
    const { inputs, outputs, weights, biases } = layers[k];
    errors[k].fill(0);
    for (let j = 0; j < outputs; j++) {
      const error = errors[k + 1][j];
      if (error === 0) continue;
      biases.slope[j] += error;
      for (let i = 0; i < inputs; i++) {
        weights.slope[j * inputs + i] += error * values[k][i];
        errors[k][i] += error * weights.values[j * inputs + i];
      }
    }
    for (let i = 0; k > 0 && i < inputs; i++) if (values[k][i] < 0) errors[k][i] *= 0.01;
  }
}

let updates = 0;
/** Adam. */
function update(rate, count) {
  updates++;
  for (const { values: now, slope, mean, square } of layers.flatMap((each) => [
    each.weights,
    each.biases,
  ])) {
    for (let i = 0; i < now.length; i++) {
      const x = slope[i] / count;
      mean[i] = 0.9 * mean[i] + 0.1 * x;
      square[i] = 0.999 * square[i] + 0.001 * x * x;
      const step = mean[i] / (1 - 0.9 ** updates);
      now[i] -= (rate * step) / (Math.sqrt(square[i] / (1 - 0.999 ** updates)) + 1e-8);
      slope[i] = 0;
    }
  }
}

/** Learns from one example. Returns how many notes were asked. */
function learn(example) {
  const isLong = example.long !== null && Math.random() < 0.6;
  const sound = isLong ? example.long : example.short;
  const [old, now] = levels(
    example,
    sound,
    !example.isDrawn && Math.random() < 0.8 ? disguise() : {},
  );
  let count = 0;
  for (let midi = LOWEST; midi <= HIGHEST; midi++) {
    const sounds = isIn(sound.sounds, midi);
    const started = isIn(example.started, midi);
    const at = midi - LOWEST_HEARD;
    const heard = Math.max(now[at], now[at + 12], now[at + 19]);
    // Almost all of them are easy silences: a few are enough.
    if (!sounds && !started && heard < 0.25 && Math.random() < 0.8) continue;
    hearingInputs(old, now, midi, isLong, values[0]);
    const answer = forward();
    const isDoubtful = isNear(sound.unknown, midi) || (!sounds && isNear(sound.sounds, midi));
    errors.at(-1)[0] = !started && isNear(example.started, midi) ? 0 : answer[0] - Number(started);
    errors.at(-1)[1] = isDoubtful ? 0 : answer[1] - Number(sounds);
    backward();
    count++;
  }
  return count;
}

const model = () => {
  const round = (x) => Number(x.toFixed(3));
  return {
    layers: layers.map(({ inputs, outputs, weights, biases }) => ({
      weights: Array.from({ length: outputs }, (_, j) =>
        [...weights.values.subarray(j * inputs, (j + 1) * inputs)].map(round),
      ),
      biases: [...biases.values].map(round),
    })),
  };
};

/** Reads the recordings with every processor. */
async function readAll(names) {
  const count = Math.max(1, availableParallelism() - 2);
  const parts = Array.from({ length: count }, (_, i) => names.filter((_, j) => j % count === i));
  const read = parts.map(
    (part) =>
      new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), { argv: [folder], workerData: part });
        worker.once("message", resolve);
        worker.once("error", reject);
      }),
  );
  return (await Promise.all(read)).flat();
}

async function main() {
  const names = readdirSync(join(folder, "ann")).map((file) => file.replace(/\.jams$/, ""));
  const learned = [
    ...(await readAll(names.filter((name) => !name.startsWith(UNSEEN)))),
    ...Array.from({ length: DRAWN }, draw),
  ];
  console.log(`${learned.length} plucks to learn from`);
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    const order = learned.map((example) => [Math.random(), example]).sort(([a], [b]) => a - b);
    const rate = 0.003 * (epoch < 0.5 * EPOCHS ? 1 : epoch < 0.8 * EPOCHS ? 0.3 : 0.08);
    let count = 0;
    for (const [i, [, example]] of order.entries()) {
      count += learn(example);
      if (i % BATCH < BATCH - 1) continue;
      if (count > 0) update(rate, count);
      count = 0;
    }
    console.log(`${epoch + 1} of ${EPOCHS}`);
  }
  writeFileSync(out, `${JSON.stringify(model())}\n`);

  /** How it does with who it never heard, one string at a time. */
  const seen = { right: 0, all: 0 };
  for (const example of await readAll(names.filter((name) => name.startsWith(UNSEEN)))) {
    if (example.shift !== 0 || example.started.length !== 1) continue;
    const [old, now] = levels(example, example.short, {});
    let best = { midi: 0, sure: 0.3 };
    for (let midi = 40; midi <= HIGHEST; midi++) {
      hearingInputs(old, now, midi, false, values[0]);
      const [sure] = forward();
      if (sure > best.sure) best = { midi, sure };
    }
    seen.all++;
    if (best.midi === Math.round(example.started[0])) seen.right++;
  }
  console.log(`Notes of the player it never heard: ${seen.right} of ${seen.all}`);
}

if (isMainThread) await main();
else parentPort.postMessage(workerData.flatMap(examplesOf));
