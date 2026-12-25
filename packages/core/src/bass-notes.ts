import { answerOf, type HearingModel } from "./heard-notes.ts";
import { midiToHz } from "./pitch.ts";

/** Enough for a bass: the sound of a take is brought here first. */
export const TAKE_RATE = 16_000;

/** Brings a sound to `TAKE_RATE`, without what does not fit in it. */
export function toTakeRate(samples: Float32Array, sampleRate: number): Float32Array {
  if (Math.abs(sampleRate - TAKE_RATE) < 1) return samples;
  const ratio = sampleRate / TAKE_RATE;
  const cut = 0.92 * Math.min(1, 1 / ratio);
  const half = Math.ceil(12 / cut);
  /** The filter is read from a table with this many places per sample. */
  const fine = 512;
  const filter = Float32Array.from({ length: (half + 1) * fine + 1 }, (_, i) => {
    const x = i / fine;
    if (x >= half) return 0;
    const angle = Math.PI * x * cut;
    const sinc = x === 0 ? 1 : Math.sin(angle) / angle;
    return cut * sinc * (0.5 + 0.5 * Math.cos((Math.PI * x) / half));
  });
  return Float32Array.from({ length: Math.floor(samples.length / ratio) }, (_, i) => {
    const center = i * ratio;
    const last = Math.min(samples.length - 1, Math.floor(center + half));
    let sum = 0;
    for (let j = Math.max(0, Math.ceil(center - half)); j <= last; j++) {
      sum += (samples[j] ?? 0) * (filter[Math.round(Math.abs(j - center) * fine)] ?? 0);
    }
    return sum;
  });
}

type Measure = (samples: Float32Array, from: number, length: number) => Float32Array;

/** Measures how strong each frequency is, in `size` places. A power of two. */
function createFft(size: number): Measure {
  const cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
  const sin = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
  const bits = Math.log2(size);
  const reversed = Uint32Array.from({ length: size }, (_, i) => {
    let turned = 0;
    for (let bit = 0; bit < bits; bit++) turned |= ((i >> bit) & 1) << (bits - 1 - bit);
    return turned;
  });
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  const strengths = new Float32Array(size / 2);
  return (samples, from, length) => {
    real.fill(0);
    imaginary.fill(0);
    for (let i = 0; i < length; i++) {
      const fade = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length);
      real[reversed[i] as number] = (samples[from + i] ?? 0) * fade;
    }
    for (let span = 2; span <= size; span *= 2) {
      const half = span / 2;
      const step = size / span;
      for (let start = 0; start < size; start += span) {
        for (let k = 0; k < half; k++) {
          const [a, b] = [start + k, start + k + half];
          const [c, s] = [cos[k * step] as number, -(sin[k * step] as number)];
          const re = (real[b] as number) * c - (imaginary[b] as number) * s;
          const im = (real[b] as number) * s + (imaginary[b] as number) * c;
          real[b] = (real[a] as number) - re;
          imaginary[b] = (imaginary[a] as number) - im;
          real[a] = (real[a] as number) + re;
          imaginary[a] = (imaginary[a] as number) + im;
        }
      }
    }
    for (let i = 0; i < strengths.length; i++) {
      strengths[i] = (4 / length) * Math.hypot(real[i] as number, imaginary[i] as number);
    }
    return strengths;
  };
}

/** Pitches that are looked at: from under a low B up to the overtones. */
const LOWEST = 23;
const PITCHES = 90;
const SPECTRUM_SIZE = 8192;
/** A string may be this far from its pitch, in semitones. */
const MISTUNED = 0.33;

/** How strong each semitone is between two samples. */
function createSpectrum(a4Hz: number): Measure {
  const fft = createFft(SPECTRUM_SIZE);
  const placeOf = (midi: number) => (midiToHz(midi, a4Hz) * SPECTRUM_SIZE) / TAKE_RATE;
  const places = Array.from({ length: PITCHES }, (_, i) => [
    placeOf(LOWEST + i - MISTUNED),
    placeOf(LOWEST + i + MISTUNED),
  ]) as [number, number][];
  return (samples, from, length) => {
    const spectrum = new Float32Array(PITCHES);
    const size = Math.min(SPECTRUM_SIZE, length, samples.length - from);
    if (size < 64) return spectrum;
    const strengths = fft(samples, from, size);
    const at = (place: number) => {
      const low = Math.floor(place);
      const [a = 0, b = 0] = [strengths[low], strengths[low + 1]];
      return a + (place - low) * (b - a);
    };
    for (const [i, [low, high]] of places.entries()) {
      if (high > strengths.length - 2) break;
      let most = Math.max(at(low), at(high));
      for (let k = Math.ceil(low); k <= high; k++) most = Math.max(most, strengths[k] ?? 0);
      spectrum[i] = most;
    }
    return spectrum;
  };
}

const FRAME = 1024;
const HOP = 80;
/** A note rises within this many hops. */
const RISE = 4;
/** Places to compare with, at each side, in hops. */
const NEAREST = 6;
const AROUND = 20;
/** Two notes are not closer than this, in seconds. */
const CLOSEST = 0.05;

/** Every moment, in seconds, when some part of the sound grew: any note, and much else. */
export function findRises(samples: Float32Array): number[] {
  const fft = createFft(2 * FRAME);
  /** The places of each band, with their weight. */
  const bands: [number, number][][] = [];
  const semitone = 2 ** (1 / 12);
  for (let hz = 60; hz < 3000; hz *= semitone) {
    const [low, middle, high] = [hz / semitone, hz, hz * semitone].map(
      (each) => (each * 2 * FRAME) / TAKE_RATE,
    ) as [number, number, number];
    const band: [number, number][] = [];
    for (let i = Math.max(1, Math.floor(low)); i <= Math.ceil(high); i++) {
      const weight = i < middle ? (i - low) / (middle - low) : (high - i) / (high - middle);
      if (weight > 0) band.push([i, weight]);
    }
    const all = band.reduce((sum, [, weight]) => sum + weight, 0);
    bands.push(all > 0 ? band.map(([i, weight]) => [i, weight / all]) : [[Math.round(middle), 1]]);
  }
  const latest: Float32Array[] = [];
  const growth: number[] = [];
  for (let center = 0; center < samples.length; center += HOP) {
    const strengths = fft(samples, center - FRAME / 2, FRAME);
    const levels = Float32Array.from(bands, (band) =>
      Math.log10(
        1 + 100 * band.reduce((sum, [i, weight]) => sum + weight * (strengths[i] ?? 0), 0),
      ),
    );
    latest.push(levels);
    const before = latest.length > RISE ? latest.shift() : undefined;
    let sum = 0;
    if (before) {
      for (let i = 0; i < levels.length; i++) {
        // A string that is bent goes to the band next to it: it did not grow.
        const old = Math.max(before[i] ?? 0, before[i - 1] ?? 0, before[i + 1] ?? 0);
        sum += Math.max(0, (levels[i] ?? 0) - old);
      }
    }
    growth.push(sum / levels.length);
  }
  const rises: number[] = [];
  for (const [i, now] of growth.entries()) {
    if (now === 0) continue;
    if (growth.slice(Math.max(0, i - NEAREST), i + NEAREST + 1).some((each) => each > now))
      continue;
    const around = growth.slice(Math.max(0, i - AROUND), i + AROUND + 1);
    if (now < around.reduce((sum, each) => sum + each, 0) / around.length) continue;
    const at = (i * HOP) / TAKE_RATE;
    if (at - (rises.at(-1) ?? Number.NEGATIVE_INFINITY) >= CLOSEST) rises.push(at);
  }
  return rises;
}

/** Semitones from a note to what is looked at, once it sounds, and while it starts. */
const AFTER = [
  -28, -24, -19, -12, -7, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, 11, 12, 13, 18, 19, 20, 24, 28,
  31, 34, 36,
];
const EARLY = [-12, -7, -5, -2, -1, 0, 1, 2, 5, 7, 12, 19, 24, 28, 31, 34, 36];
export const BASS_INPUTS = AFTER.length + 2 * EARLY.length + 4;
/** When to look, from a rise, in seconds: before it, at the start and once it sounds. */
const WINDOWS = [
  [-0.15, -0.01],
  [0, 0.08],
  [0.04, 0.19],
] as const;
/** From here the pitches are only overtones and the noise of the finger. */
const OVERTONES = 45;

/** How strong each semitone is, before a moment, right after it and once it sounds. */
export type Surroundings = readonly [Float32Array, Float32Array, Float32Array];

export function createSurroundings(a4Hz: number) {
  const spectrum = createSpectrum(a4Hz);
  return (samples: Float32Array, at: number): Surroundings =>
    WINDOWS.map(([from, to]) => {
      const start = Math.max(0, Math.round((at + from) * TAKE_RATE));
      const end = Math.min(samples.length, Math.round((at + to) * TAKE_RATE));
      return spectrum(samples, start, end - start);
    }) as unknown as Surroundings;
}

/** What the network is told: it only knows how loud each thing is next to the loudest. */
export function bassInputs(surroundings: Surroundings) {
  const [, now, later] = surroundings;
  const loudest = Math.max(1e-9, ...now, ...later);
  const [before, early, after] = surroundings.map((each) =>
    each.map((x) => (x > 0 ? Math.max(0, 1 + Math.log10(x / loudest) / 3) : 0)),
  ) as unknown as Surroundings;
  let [grown, sharp, grew] = [0, 0, 0];
  for (let i = 0; i < PITCHES; i++) {
    const by = (early[i] ?? 0) - (before[i] ?? 0);
    grown += Math.max(0, by);
    if (by > 0.08) grew++;
    if (i >= OVERTONES) sharp += by;
  }
  const rise = [(4 * grown) / PITCHES, (4 * sharp) / (PITCHES - OVERTONES), grew / PITCHES];
  return (midi: number): Float32Array => {
    const at = midi - LOWEST;
    return Float32Array.from([
      ...AFTER.map((step) => after[at + step] ?? 0),
      ...EARLY.map((step) => early[at + step] ?? 0),
      ...EARLY.map((step) => before[at + step] ?? 0),
      (midi - 22) / 45,
      ...rise,
    ]);
  };
}

/** Something that may be a note, with how sure each pitch is, from 0 to 1. */
export interface MaybeNote {
  /** In seconds. */
  readonly at: number;
  readonly sure: ReadonlyMap<number, number>;
}

/** From how sure something is, to odds that can be added, and back. */
export const oddsOf = (sure: number): number => {
  const kept = Math.min(0.9999, Math.max(0.0001, sure));
  return Math.log(kept / (1 - kept));
};
const sureOf = (odds: number) => 1 / (1 + Math.exp(-odds));

/** A pluck of the live detector is this close, in seconds. */
const SAME_PLUCK = 0.05;
/** What it adds to the odds that there is a note, and to those of the pitch that it heard. */
const PLUCKED = 2.5;
const SAME_PITCH = 2;

/** Joins what the live detector heard: each one misses notes that the other finds. */
export const withPlucks = (
  maybe: readonly MaybeNote[],
  plucks: readonly { readonly at: number; readonly midi: number | null }[],
): MaybeNote[] =>
  maybe.map(({ at, sure }) => {
    const pluck = plucks.find((each) => Math.abs(each.at - at) < SAME_PLUCK);
    if (!pluck) return { at, sure };
    const heard = pluck.midi === null ? null : Math.round(pluck.midi);
    const joined = [...sure].map(([midi, x]): [number, number] => [
      midi,
      sureOf(oddsOf(x) + PLUCKED + (midi === heard ? SAME_PITCH : 0)),
    ]);
    return { at, sure: new Map(joined) };
  });

/** A hand that moves over the strings sounds this much less than a note. */
const FAINT = 0.25;

/** Takes out what is too faint to be a note, unless the live detector heard it too. */
export function withoutNoise(
  maybe: readonly MaybeNote[],
  plucks: readonly { readonly at: number; readonly level: number; readonly midi: number | null }[],
  levelAt: (at: number) => number,
): MaybeNote[] {
  const notes = plucks.filter(({ midi }) => midi !== null).map(({ level }) => level);
  const usual = notes.toSorted((a, b) => a - b)[notes.length >> 1] ?? 0;
  return maybe.filter(
    ({ at }) =>
      levelAt(at) >= FAINT * usual || plucks.some((each) => Math.abs(each.at - at) < SAME_PLUCK),
  );
}

/**
 * Looks for the notes of a recorded bass, also those plucked while others ring. Slower and
 * far better than the detector, which has to answer at once (ADR 0040).
 */
export async function findBassNotes(
  /** Each one is wrong about other notes: what counts is what they say together. */
  models: readonly HearingModel[],
  { samples, sampleRate }: { readonly samples: Float32Array; readonly sampleRate: number },
  { lowest, highest, a4Hz }: { lowest: number; highest: number; a4Hz: number },
  /** Lets the screen breathe. */
  rest: () => Promise<void> = async () => {},
): Promise<MaybeNote[]> {
  const answers = models.map(answerOf);
  const sound = toTakeRate(samples, sampleRate);
  await rest();
  const rises = findRises(sound);
  const around = createSurroundings(a4Hz);
  const found: MaybeNote[] = [];
  for (const [i, at] of rises.entries()) {
    if (i % 20 === 0) await rest();
    const inputs = bassInputs(around(sound, at));
    const sure = new Map<number, number>();
    for (let midi = lowest; midi <= highest; midi++) {
      const asked = inputs(midi);
      const odds = answers.reduce((sum, answer) => sum + oddsOf(answer(asked)[0] ?? 0), 0);
      sure.set(midi, sureOf(odds / answers.length));
    }
    found.push({ at, sure });
  }
  return found;
}
