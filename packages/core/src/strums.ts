import { chromaOf, type HeardChord, judgeChord } from "./chords.ts";

/** What is compared, in seconds: just before the pluck, and once a click of the metronome is over. */
const BEFORE = [-0.06, -0.005] as const;
const AFTER = [0.04, 0.1] as const;
/** Quieter than this, next to the loudest moments, it is noise. */
const FLOOR = 0.12;
/** Pieces to look for the loudest moments, in seconds, and how many are louder. */
const PIECE = 0.1;
const LOUDEST = 0.05;
/** The pick takes a while to cross the strings, in seconds. */
const CROSSING = 0.08;
/** Before the next strum, in seconds. */
const MARGIN = 0.005;

/**
 * Which of the plucks that the detector noticed were strings, alone or many at once, and
 * not a click nor strings that beat against each other. In seconds from the start.
 */
export function findStrums(
  samples: Float32Array,
  sampleRate: number,
  attacks: readonly number[],
): number[] {
  const loudness = (from: number, to: number) => {
    const start = Math.max(0, Math.round(from * sampleRate));
    const end = Math.min(samples.length, Math.round(to * sampleRate));
    let sum = 0;
    for (let i = start; i < end; i++) sum += (samples[i] ?? 0) ** 2;
    return Math.sqrt(sum / Math.max(1, end - start));
  };
  const count = Math.floor(samples.length / sampleRate / PIECE);
  const pieces = Array.from({ length: count }, (_, i) => loudness(i * PIECE, (i + 1) * PIECE));
  const loud = pieces.toSorted((a, b) => b - a)[Math.floor(LOUDEST * count)] ?? 0;
  const found: number[] = [];
  for (const at of attacks) {
    if (at - (found.at(-1) ?? Number.NEGATIVE_INFINITY) < CROSSING) continue;
    const after = loudness(at + AFTER[0], at + AFTER[1]);
    if (after > FLOOR * loud && after > loudness(at + BEFORE[0], at + BEFORE[1])) found.push(at);
  }
  return found;
}

/** At home a pick takes long to cross the strings: a chord is clear from here, in seconds. */
const CHORD_FROM = 0.2;
export const CHORD_TO = 0.45;
/** A quick strum is heard from earlier, to have at least this much of it. */
const CHORD_EARLIEST = 0.05;
const CHORD_ENOUGH = 0.2;

/** The part of a strum that tells its chord, in seconds from it, when another one follows. */
export function clearPart(next = Number.POSITIVE_INFINITY): readonly [number, number] {
  const to = Math.min(CHORD_TO, next - MARGIN);
  return [Math.min(CHORD_FROM, Math.max(CHORD_EARLIEST, to - CHORD_ENOUGH)), to];
}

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
  attacks: readonly number[],
): Strum[] {
  const all = findStrums(samples, sampleRate, attacks);
  return all.map((at, i) => {
    const [from, to] = clearPart((all[i + 1] ?? Number.POSITIVE_INFINITY) - at);
    const piece = samples.subarray((at + from) * sampleRate, (at + to) * sampleRate);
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
