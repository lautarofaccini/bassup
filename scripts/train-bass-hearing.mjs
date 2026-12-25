// Trains the networks that find the notes of a recorded bass (ADR 0040).
// Needs GuitarSet (https://zenodo.org/records/3371780): its annotations in <folder>/ann and the
// recordings of the microphone in <folder>/mic. It is heard an octave lower, next to drawn basses.
// node --max-old-space-size=8000 scripts/train-bass-hearing.mjs <folder> [out.json]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import {
  BASS_INPUTS,
  bassInputs,
  createSurroundings,
  findRises,
  TAKE_RATE,
  toTakeRate,
} from "../packages/core/src/bass-notes.ts";

const [folder, out = "packages/content/src/bass-hearing.json"] = process.argv.slice(2);
if (!folder) throw new Error("The folder of GuitarSet is missing");
/** Nobody hears this player until the end. */
const UNSEEN = "05";
const PHRASES = Number(process.env.PHRASES ?? 6000);
const HIDDEN = [64, 24];
const BATCH = 8;
/** One network for each: its turns, and the share of the guitar that it hears in each one. */
const NETWORKS = [
  { epochs: 9, guitar: 0.05 },
  { epochs: 7, guitar: 0.2 },
];
/** Notes that are asked. */
const [LOWEST, HIGHEST] = [22, 70];
const FIRST_PITCH = 23;

const random = Math.random;
/** Around 0, almost never beyond 1.5. */
const about = () => (random() + random() + random() - 1.5) / 0.5;
const surroundingsAt = createSurroundings(440);

function readWav(file) {
  const bytes = readFileSync(file);
  let rate = 0;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = bytes.toString("latin1", at, at + 4);
    const length = bytes.readUInt32LE(at + 4);
    if (id === "fmt ") rate = bytes.readUInt32LE(at + 12);
    if (id === "data") {
      const count = Math.floor(Math.min(length, bytes.length - at - 8) / 2);
      const samples = Float32Array.from(
        { length: count },
        (_, i) => bytes.readInt16LE(at + 8 + 2 * i) / 32768,
      );
      return { samples, rate };
    }
    at += 8 + length + (length & 1);
  }
  throw new Error(file);
}

/** What there is at each rise of a sound: the notes that start there, and those very near. */
const examplesOf = (samples, notes, same, player) =>
  findRises(samples).map((at) => ({
    player,
    around: surroundingsAt(samples, at),
    starts: notes.filter((note) => Math.abs(note.at - at) < same).map(({ midi }) => midi),
    near: notes
      .filter((note) => Math.abs(note.at - at) >= same && Math.abs(note.at - at) < 0.12)
      .map(({ midi }) => midi),
  }));

/** A guitar that is played slower sounds lower: an octave, or some semitones more. */
function guitar(name) {
  const { samples, rate } = readWav(join(folder, "mic", `${name}_mic.wav`));
  const notes = JSON.parse(readFileSync(join(folder, "ann", `${name}.jams`), "utf8"))
    .annotations.filter(({ namespace }) => namespace === "note_midi")
    .flatMap(({ data }) => data.map(({ time, value }) => ({ at: time, midi: value })));
  return [12, 13 + Math.floor(5 * random())].flatMap((down) => {
    const slower = 2 ** (down / 12);
    const lower = notes.map(({ at, midi }) => ({ at: at * slower, midi: midi - down }));
    return examplesOf(toTakeRate(samples, rate / slower), lower, 0.05, name.slice(0, 2));
  });
}

/** Where a drawn bass plays: a low string that comes back, others that ring, a hand that moves. */
function phrase() {
  const lowest = [23, 24, 26, 28, 28, 28, 28, 22, 25, 27][Math.floor(10 * random())];
  const strings = [0, 5, 10, 15].map((up) => lowest + up);
  const beat = 0.11 + 0.35 * random();
  const pedal = random() < 0.65 ? Math.floor(3 * random()) : null;
  const rings = random() < 0.6;
  let hand = Math.floor(9 * random());
  let at = 0.3;
  const notes = [];
  const last = [];
  for (let i = 12 + Math.floor(14 * random()); i > 0; i--) {
    const isOpen = pedal !== null && random() < 0.55;
    const string = isOpen ? pedal : Math.floor(4 * random());
    if (random() < 0.1) hand = Math.floor(12 * random());
    const fret = isOpen || random() < 0.15 ? 0 : hand + Math.floor(4 * random());
    last.forEach((each, other) => {
      if (!each) return;
      if (other === string) {
        each.end = Math.min(each.end, at - (random() < 0.5 ? 0 : 0.01 + 0.03 * random()));
      } else if (!(rings && random() < 0.7)) {
        each.end = Math.min(each.end, at + 0.01 + 0.08 * random());
      }
    });
    const end = at + (random() < 0.15 ? 0.5 * beat : 9);
    const note = { at, end, midi: strings[string] + fret, volume: 10 ** (-0.5 * random()) };
    notes.push(note);
    last[string] = note;
    at += beat * [1, 1, 1, 1, 2, 0.5, 1.5][Math.floor(7 * random())] * (1 + 0.03 * about());
  }
  return { notes, seconds: at + 0.5 };
}

const OVERTONES = 40;
const FASTEST = 6000;

/** Its strings, its fingers and the noise of the room. */
function drawnBass() {
  const { notes, seconds } = phrase();
  const samples = new Float32Array(Math.ceil(seconds * TAKE_RATE));
  const tilt = 0.3 + 2.4 * random();
  const plucked = 0.08 + 0.25 * random();
  const stiff = 10 ** (-4.6 + 1.2 * random());
  const decay = random() < 0.25 ? 0.15 : 0.5 + 3 * random();
  const spread = 4 + 10 * random();
  const color = Array.from({ length: OVERTONES + 1 }, () => (spread * about()) / 2);
  const damped = Math.exp(-1 / (0.012 * TAKE_RATE));
  for (const { at, end, midi, volume } of notes) {
    const hz = 440 * 2 ** ((midi - 69 + 0.12 * about()) / 12);
    const from = Math.round(at * TAKE_RATE);
    const stop = end * TAKE_RATE;
    const to = Math.min(samples.length, Math.round(stop) + 1600);
    for (let k = 1; k <= OVERTONES; k++) {
      const pitch = hz * k * Math.sqrt(1 + stiff * k * k);
      if (pitch > FASTEST) break;
      const shape = Math.abs(Math.sin(Math.PI * k * plucked) + 0.05) / k ** tilt;
      let loud = volume * shape * 10 ** ((color[k] + 3 * about()) / 20);
      if (loud < 1e-4) continue;
      const turn = (2 * Math.PI * pitch) / TAKE_RATE;
      const phase = 2 * Math.PI * random();
      const fade = Math.exp(-(1 + 0.12 * k) / decay / TAKE_RATE);
      const rise = 0.002 * TAKE_RATE * (1 + random());
      for (let i = from; i < to; i++) {
        samples[i] += loud * Math.sin(phase + turn * (i - from)) * Math.min(1, (i - from) / rise);
        loud *= i > stop ? fade * damped : fade;
      }
    }
    const scratch = volume * 0.3 * 10 ** (-1.5 * random());
    const dull = 0.1 + 0.6 * random();
    let low = 0;
    for (let i = from; i < Math.min(samples.length, from + 400); i++) {
      low += dull * (2 * random() - 1 - low);
      samples[i] += scratch * low * Math.exp(-(i - from) / 80);
    }
  }
  const loudest = samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const room = 3 * loudest * 10 ** (-2 - 2.5 * random());
  let low = 0;
  for (let i = 0; i < samples.length; i++) {
    low += 0.3 * (2 * random() - 1 - low);
    samples[i] += room * low;
  }
  return examplesOf(samples, notes, 0.04, "drawn");
}

/** What a microphone, a speaker and a room do: many take away the lowest part of a bass. */
function equipment(pitches) {
  const cut = random() < 0.85 ? (random() < 0.5 ? 50 : 35) * 2 ** (2 * random()) : null;
  const order = 1 + 3.5 * random();
  const slope = (12 * random() - 6) / 20;
  const uneven = 9 * random();
  const step = 2 + Math.floor(5 * random());
  const knots = Array.from({ length: Math.ceil(pitches / step) + 2 }, () => uneven * about());
  return Float32Array.from({ length: pitches }, (_, i) => {
    const hz = 440 * 2 ** ((i + FIRST_PITCH - 69) / 12);
    const passed = cut === null ? 1 : ((hz / cut) ** 2 / Math.hypot(1, (hz / cut) ** 2)) ** order;
    const [knot, part] = [Math.floor(i / step), (i % step) / step];
    const bump = knots[knot] + part * (knots[knot + 1] - knots[knot]);
    return passed * 10 ** (slope * Math.log2(hz / 300) + bump / 20);
  });
}

function heardThrough(around) {
  if (random() > 0.93) return around;
  const gains = equipment(around[0].length);
  const through = around.map((each) => each.map((x, i) => x * gains[i]));
  const loudest = Math.max(1e-9, ...through[1], ...through[2]);
  const noise = loudest * 10 ** (2.2 * random() - 4);
  return through.map((each) => each.map((x) => Math.hypot(x, noise * (0.4 + random()))));
}

/** Adam, with as many layers as needed. The last one is a probability. */
function createNetwork(sizes) {
  const slots = (length, value) => ({
    value: Float32Array.from({ length }, value),
    slope: new Float32Array(length),
    mean: new Float32Array(length),
    square: new Float32Array(length),
  });
  const layers = sizes.slice(1).map((outputs, i) => ({
    inputs: sizes[i],
    outputs,
    weights: slots(outputs * sizes[i], () => about() / Math.sqrt(sizes[i])),
    biases: slots(outputs, () => 0),
  }));
  const values = sizes.map((size) => new Float32Array(size));
  const errors = sizes.map((size) => new Float32Array(size));
  let steps = 0;
  return {
    layers,
    ask(inputs) {
      values[0].set(inputs);
      layers.forEach(({ inputs: count, outputs, weights, biases }, k) => {
        for (let j = 0; j < outputs; j++) {
          let sum = biases.value[j];
          for (let i = 0; i < count; i++) sum += weights.value[j * count + i] * values[k][i];
          const isLast = k === layers.length - 1;
          values[k + 1][j] = isLast ? 1 / (1 + Math.exp(-sum)) : sum > 0 ? sum : 0.01 * sum;
        }
      });
      return values.at(-1)[0];
    },
    blame(error) {
      errors.at(-1)[0] = error;
      for (let k = layers.length - 1; k >= 0; k--) {
        const { inputs: count, outputs, weights, biases } = layers[k];
        errors[k].fill(0);
        for (let j = 0; j < outputs; j++) {
          const mine = errors[k + 1][j];
          biases.slope[j] += mine;
          for (let i = 0; i < count; i++) {
            weights.slope[j * count + i] += mine * values[k][i];
            errors[k][i] += mine * weights.value[j * count + i];
          }
        }
        if (k > 0)
          values[k].forEach((x, i) => {
            if (x < 0) errors[k][i] *= 0.01;
          });
      }
    },
    learn(rate, count) {
      steps++;
      const [first, second] = [1 - 0.9 ** steps, 1 - 0.999 ** steps];
      for (const each of layers.flatMap(({ weights, biases }) => [weights, biases])) {
        for (let i = 0; i < each.value.length; i++) {
          const slope = each.slope[i] / count;
          each.mean[i] = 0.9 * each.mean[i] + 0.1 * slope;
          each.square[i] = 0.999 * each.square[i] + 0.001 * slope * slope;
          each.value[i] -=
            (rate * each.mean[i]) / first / (Math.sqrt(each.square[i] / second) + 1e-8);
          each.slope[i] = 0;
        }
      }
    },
  };
}

const has = (all, midi, by) => all.some((each) => Math.abs(each - midi) < by);

function train(examples, { epochs, guitar: share }) {
  const network = createNetwork([BASS_INPUTS, ...HIDDEN, 1]);
  const known = examples.filter(({ player }) => player !== UNSEEN);
  for (let epoch = 0; epoch < epochs; epoch++) {
    const rate = 0.003 * (epoch < epochs / 2 ? 1 : epoch < 0.8 * epochs ? 0.3 : 0.08);
    let asked = 0;
    let turn = 0;
    for (const { player, around, starts, near } of known.toSorted(() => random() - 0.5)) {
      if (player !== "drawn" && random() > share) continue;
      if (starts.length === 0 && random() < 0.5) continue;
      const heard = heardThrough(around);
      const loudest = Math.max(1e-9, ...heard[1], ...heard[2]);
      const inputsOf = bassInputs(heard);
      for (let midi = LOWEST; midi <= HIGHEST; midi++) {
        const isThere = has(starts, midi, 0.51);
        if (!isThere) {
          if (has(starts, midi, 0.8) || has(near, midi, 0.8)) continue;
          // Most of the pitches have nothing at all, and teach nothing.
          const at = midi - FIRST_PITCH;
          const most = Math.max(...[0, 12, 19].map((up) => heard[2][at + up] ?? 0));
          const isSilent = most < loudest * 10 ** -1.8;
          if (random() < (isSilent ? 0.95 : 0.4)) continue;
        }
        network.blame(network.ask(inputsOf(midi)) - (isThere ? 1 : 0));
        asked++;
      }
      if (++turn % BATCH === 0 && asked > 0) {
        network.learn(rate, asked);
        asked = 0;
      }
    }
    console.log(`turn ${epoch + 1} of ${epochs}: ${check(network, examples)}`);
  }
  const short = (x) => Number(x.toFixed(3));
  return {
    layers: network.layers.map(({ inputs, outputs, weights, biases }) => ({
      weights: Array.from({ length: outputs }, (_, j) =>
        Array.from(weights.value.subarray(j * inputs, (j + 1) * inputs), short),
      ),
      biases: Array.from(biases.value, short),
    })),
  };
}

/** Notes alone of the guitarist that it never heard. */
function check(network, examples) {
  const alone = examples.filter(({ player, starts }) => player === UNSEEN && starts.length === 1);
  const right = alone.filter(({ around, starts: [asked] }) => {
    const inputsOf = bassInputs(around);
    let best = { midi: 0, sure: 0.5 };
    for (let midi = 28; midi <= 64; midi++) {
      const sure = network.ask(inputsOf(midi));
      if (sure > best.sure) best = { midi, sure };
    }
    return best.midi === Math.round(asked);
  });
  return `${((100 * right.length) / Math.max(1, alone.length)).toFixed(1)} % right`;
}

if (isMainThread) {
  const names = readdirSync(join(folder, "ann")).map((file) => file.replace(".jams", ""));
  const count = availableParallelism();
  const parts = await Promise.all(
    Array.from({ length: count }, (_, k) => {
      const mine = {
        names: names.filter((_name, i) => i % count === k),
        phrases: Math.ceil(PHRASES / count),
      };
      const worker = new Worker(new URL(import.meta.url), {
        argv: process.argv.slice(2),
        workerData: mine,
      });
      return new Promise((resolve, reject) => {
        worker.once("message", resolve);
        worker.once("error", reject);
      });
    }),
  );
  const examples = parts.flat();
  console.log(`${examples.length} examples`);
  writeFileSync(out, `${JSON.stringify(NETWORKS.map((each) => train(examples, each)))}\n`);
} else {
  const { names, phrases } = workerData;
  parentPort.postMessage([
    ...names.flatMap(guitar),
    ...Array.from({ length: phrases }, drawnBass).flat(),
  ]);
}
