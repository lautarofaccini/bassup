import { chromaOf, type HeardChord, judgeChord } from "./chords.ts";

/** The sound is looked at in pieces of this length, in seconds. */
const FRAME = 0.005;
/** How much sharper than just before the sound gets when the pick crosses the strings. */
const SHARPER = 1.35;
/** Pieces before a strum that it is compared with, and after it to see that it stays. */
const BEFORE = 8;
const STAYS_FROM = 12;
const STAYS_TO = 18;
/** Quieter than this, next to the sharpest moment, it is noise. */
const FLOOR = 0.02;
/** The pick takes a while to cross the strings, in seconds. */
const CROSSING = 0.1;

/**
 * When many strings are played at once, in seconds from the start. They have no single
 * note, but the pick always brings back the high frequencies that fade first.
 */
export function findStrums(samples: Float32Array, sampleRate: number): number[] {
  const size = Math.round(FRAME * sampleRate);
  const sharpness = Array.from({ length: Math.floor((samples.length - 2) / size) }, (_, frame) => {
    let sum = 0;
    for (let i = 2 + frame * size; i < 2 + (frame + 1) * size; i++) {
      const bend = (samples[i] ?? 0) - 2 * (samples[i - 1] ?? 0) + (samples[i - 2] ?? 0);
      sum += bend * bend;
    }
    return Math.sqrt(sum / size);
  });
  const most = sharpness.reduce((max, each) => Math.max(max, each), 0);
  const found: number[] = [];
  for (const [i, now] of sharpness.entries()) {
    const before = Math.max(0, ...sharpness.slice(Math.max(0, i - BEFORE), i));
    if (now <= FLOOR * most || now <= SHARPER * before) continue;
    const at = i * FRAME;
    if (at - (found.at(-1) ?? Number.NEGATIVE_INFINITY) < CROSSING) continue;
    // A click of the metronome is over by then.
    if (Math.max(0, ...sharpness.slice(i + STAYS_FROM, i + STAYS_TO)) <= before) continue;
    found.push(at);
  }
  return found;
}

/** The strum itself is noise. A chord is clear from here, in seconds. */
export const CHORD_FROM = 0.05;
/** Listening for longer does not tell more. */
export const CHORD_LENGTH = 0.35;

export interface Strum {
  readonly at: number;
  /** Which of the chords it was. Null when it was none of them. */
  readonly chord: number | null;
}

/** The strums of a recording, and which of some chords each one is. */
export function hearStrums(
  samples: Float32Array,
  sampleRate: number,
  a4Hz: number,
  chords: readonly HeardChord[],
): Strum[] {
  const all = findStrums(samples, sampleRate);
  return all.map((at, i) => {
    const from = at + CHORD_FROM;
    const to = Math.min(from + CHORD_LENGTH, (all[i + 1] ?? Number.POSITIVE_INFINITY) - FRAME);
    const piece = samples.subarray(from * sampleRate, to * sampleRate);
    const chroma = chromaOf(piece, sampleRate, a4Hz);
    const [best] = chords
      .flatMap((chord, index) => {
        const verdict = judgeChord(chroma, chord);
        return verdict?.right ? [{ index, likeness: verdict.likeness }] : [];
      })
      .toSorted((a, b) => b.likeness - a.likeness);
    return { at, chord: best?.index ?? null };
  });
}
