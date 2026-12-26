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
export function createFft(size: number): Measure {
  // Two samples in a row are one complex number: half of the work.
  const places = size / 2;
  const cos = Float64Array.from({ length: places }, (_, i) => Math.cos((2 * Math.PI * i) / size));
  const sin = Float64Array.from({ length: places }, (_, i) => Math.sin((2 * Math.PI * i) / size));
  const bits = Math.log2(places);
  const reversed = Uint32Array.from({ length: places }, (_, i) => {
    let turned = 0;
    for (let bit = 0; bit < bits; bit++) turned |= ((i >> bit) & 1) << (bits - 1 - bit);
    return turned;
  });
  const real = new Float64Array(places);
  const imaginary = new Float64Array(places);
  const strengths = new Float32Array(places);
  return (samples, from, length) => {
    real.fill(0);
    imaginary.fill(0);
    const turn = (2 * Math.PI) / length;
    for (let i = 0; i < length; i++) {
      const at = from + i;
      if (at < 0 || at >= samples.length) continue;
      const value = (samples[at] as number) * (0.5 - 0.5 * Math.cos(turn * (i + 0.5)));
      if (i & 1) imaginary[reversed[i >> 1] as number] = value;
      else real[reversed[i >> 1] as number] = value;
    }
    for (let half = 1; half < places; half *= 2) {
      const step = places / half;
      for (let k = 0; k < half; k++) {
        const c = cos[k * step] as number;
        const s = sin[k * step] as number;
        for (let a = k; a < places; a += 2 * half) {
          const b = a + half;
          const [x, y] = [real[b] as number, imaginary[b] as number];
          const re = x * c + y * s;
          const im = y * c - x * s;
          real[b] = (real[a] as number) - re;
          imaginary[b] = (imaginary[a] as number) - im;
          real[a] = (real[a] as number) + re;
          imaginary[a] = (imaginary[a] as number) + im;
        }
      }
    }
    // Takes apart the samples that went together.
    for (let i = 0; i < places; i++) {
      const other = (places - i) & (places - 1);
      const evenRe = ((real[i] as number) + (real[other] as number)) / 2;
      const evenIm = ((imaginary[i] as number) - (imaginary[other] as number)) / 2;
      const oddRe = ((imaginary[i] as number) + (imaginary[other] as number)) / 2;
      const oddIm = ((real[other] as number) - (real[i] as number)) / 2;
      const c = cos[i] as number;
      const s = sin[i] as number;
      const re = evenRe + oddRe * c + oddIm * s;
      const im = evenIm + oddIm * c - oddRe * s;
      strengths[i] = (4 / length) * Math.sqrt(re * re + im * im);
    }
    return strengths;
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
    const levels = new Float32Array(bands.length);
    for (const [at, band] of bands.entries()) {
      let sum = 0;
      for (const [i, weight] of band) sum += weight * (strengths[i] as number);
      levels[at] = Math.log10(1 + 100 * sum);
    }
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
/** A pluck of the live detector is this close, in seconds. */
const SAME_PLUCK = 0.05;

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
