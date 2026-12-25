import { HIGHEST_HEARD, LOWEST_HEARD, spectrumOf } from "./spectrum.ts";

/** A small network, trained with real guitars (ADR 0038). Each layer has its weights by output. */
export interface HearingModel {
  readonly layers: readonly {
    readonly weights: readonly (readonly number[])[];
    readonly biases: readonly number[];
  }[];
}

/** Semitones from a note to what is looked at, after the pick and before it. */
const AFTER = [
  -28, -24, -19, -12, -7, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 7, 11, 12, 13, 18, 19, 20, 24, 28,
  31, 34, 36,
];
const BEFORE = [-12, -1, 0, 1, 12, 19, 24, 28];
export const HEARING_INPUTS = AFTER.length + BEFORE.length + 2;

/** From 0, a thousand times quieter than the loudest pitch or less, to 1. */
export function levelsOf(spectrum: Float32Array, loudest: number): Float32Array {
  return spectrum.map((x) =>
    x > 0 && loudest > 0 ? Math.max(0, 1 + Math.log10(x / loudest) / 3) : 0,
  );
}

/** What the network is told about one note. */
export function hearingInputs(
  before: Float32Array,
  after: Float32Array,
  midi: number,
  isLong: boolean,
  into = new Float32Array(HEARING_INPUTS),
): Float32Array {
  const at = midi - LOWEST_HEARD;
  let i = 0;
  for (const step of AFTER) into[i++] = after[at + step] ?? 0;
  for (const step of BEFORE) into[i++] = before[at + step] ?? 0;
  into[i++] = at / (HIGHEST_HEARD - LOWEST_HEARD);
  into[i] = isLong ? 1 : 0;
  return into;
}

/** From 0 to 1, how sure it is of each note of a sound. */
export interface HeardNotes {
  /** That it was just played, over whatever was ringing. */
  readonly started: (midi: number) => number;
  readonly sounds: (midi: number) => number;
}

/** Hears the notes of a sound, given the one just before the pick. Null in silence. */
export type Hearing = (
  before: Float32Array,
  after: Float32Array,
  sampleRate: number,
  a4Hz: number,
) => HeardNotes | null;

/** Sounds over this, in seconds, are long for the network. */
const LONG = 0.24;
const LEAK = 0.01;

/** Asks a network. */
export const answerOf =
  ({ layers }: HearingModel) =>
  (inputs: Float32Array): readonly number[] =>
    layers.reduce<ArrayLike<number>>((values, { weights, biases }, layer) => {
      const isLast = layer === layers.length - 1;
      return weights.map((row, i) => {
        const sum = row.reduce(
          (total, weight, j) => total + weight * (values[j] ?? 0),
          biases[i] ?? 0,
        );
        if (isLast) return 1 / (1 + Math.exp(-sum));
        return sum > 0 ? sum : LEAK * sum;
      });
    }, inputs) as readonly number[];

export function createHearing(model: HearingModel): Hearing {
  const answer = answerOf(model);
  return (before, after, sampleRate, a4Hz) => {
    const now = spectrumOf(after, sampleRate, a4Hz);
    const loudest = now.reduce((max, x) => Math.max(max, x), 0);
    if (loudest === 0) return null;
    const levels = levelsOf(now, loudest);
    const old = levelsOf(spectrumOf(before, sampleRate, a4Hz), loudest);
    const isLong = after.length / sampleRate > LONG;
    const known = new Map<number, readonly number[]>();
    const of = (midi: number, output: 0 | 1) => {
      const found = known.get(midi) ?? answer(hearingInputs(old, levels, midi, isLong));
      known.set(midi, found);
      return found[output] ?? 0;
    };
    return { started: (midi) => of(midi, 0), sounds: (midi) => of(midi, 1) };
  };
}

/** Less sure than this, a string of a chord did not sound. */
const SILENT = 0.02;

/** Which of the notes of a chord did not sound, by their place in the list. */
export const silentNotes = ({ sounds }: HeardNotes, notes: readonly number[]): number[] =>
  notes.flatMap((midi, i) => (sounds(midi) < SILENT ? [i] : []));

/** Less sure than this, nothing that can be told was played. */
const STARTED = 0.3;
/** This sure, it was played even if the sound did not get louder: a soft pick over others. */
const SURELY = 0.85;

/** Which of some notes was just played. When it did not get louder, it has to be clear. */
export function startedNote(
  heard: HeardNotes | null,
  notes: readonly number[],
  isLouder = true,
): number | null {
  let best: { midi: number; sure: number } | null = null;
  for (const midi of heard ? notes : []) {
    const sure = heard?.started(midi) ?? 0;
    if (sure > (best?.sure ?? (isLouder ? STARTED : SURELY))) best = { midi, sure };
  }
  return best?.midi ?? null;
}
