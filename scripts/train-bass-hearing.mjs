// Trains the networks that find the notes of a recorded bass (ADR 0040).
// Needs GuitarSet (https://zenodo.org/records/3371780): its annotations in <folder>/ann and the
// recordings of the microphone in <folder>/mic. It is heard an octave lower, next to drawn basses.
// node --max-old-space-size=8000 scripts/train-bass-hearing.mjs <folder> [out.json]
import { readdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import {
  BASS_INPUTS,
  bassInputs,
  createSurroundings,
  findRises,
} from "../packages/core/src/bass-notes.ts";
import { about, drawnBass, slowGuitar } from "./bass-sounds.mjs";
import { createNetwork, modelOf } from "./network.mjs";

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
const surroundingsAt = createSurroundings(440);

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

/** An octave lower, or some semitones more. */
const guitar = (name) =>
  [12, 13 + Math.floor(5 * random())].flatMap((down) => {
    const { samples, notes } = slowGuitar(folder, name, down);
    return examplesOf(samples, notes, 0.05, name.slice(0, 2));
  });

function drawn() {
  const { samples, notes } = drawnBass();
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
  return modelOf(network);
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
    ...Array.from({ length: phrases }, drawn).flat(),
  ]);
}
