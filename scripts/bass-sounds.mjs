// Sounds to train what hears a bass (ADR 0041 and 0042).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TAKE_RATE, toTakeRate } from "../packages/core/src/bass-notes.ts";

const random = Math.random;
/** Around 0, almost never beyond 1.5. */
export const about = () => (random() + random() + random() - 1.5) / 0.5;

export function readWav(file) {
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

/** A guitar of GuitarSet that is played slower: it sounds `down` semitones lower. */
export function slowGuitar(folder, name, down) {
  const { samples, rate } = readWav(join(folder, "mic", `${name}_mic.wav`));
  const slower = 2 ** (down / 12);
  const notes = JSON.parse(readFileSync(join(folder, "ann", `${name}.jams`), "utf8"))
    .annotations.filter(({ namespace }) => namespace === "note_midi")
    .flatMap(({ data }) =>
      data.map(({ time, value }) => ({ at: time * slower, midi: value - down })),
    );
  return { samples: toTakeRate(samples, rate / slower), notes };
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
export function drawnBass() {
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
  return { samples, notes };
}
