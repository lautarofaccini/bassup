import { hzToMidi } from "./pitch.ts";

/** Close enough to go to the next string, in cents. */
export const IN_TUNE = 5;
/** Off by this much, the notes sound wrong. A hard pluck alone does not. */
const OUT_OF_TUNE = 30;
/** Notes that have to agree before saying that a string is out of tune. */
const ENOUGH = 4;

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** Steady reading out of the latest ones, in cents from a note. */
export function centsFrom(midi: number, hz: readonly number[], a4Hz: number): number | null {
  if (hz.length === 0) return null;
  return 100 * (hzToMidi(median(hz), a4Hz) - midi);
}

/** Whether the latest right notes of a string are all off to the same side. */
export function isOutOfTune(cents: readonly number[]): boolean {
  const latest = cents.slice(-ENOUGH);
  return (
    latest.length === ENOUGH &&
    (latest.every((each) => each > OUT_OF_TUNE) || latest.every((each) => each < -OUT_OF_TUNE))
  );
}

/** Range to hear a string that may be far from its note, in semitones. */
const REACH = 7;

/** Detection range of the tuner: any string, up to REACH semitones off. */
export function tunerRange(strings: readonly { readonly midi: number }[]): [number, number] {
  const midi = strings.map((string) => string.midi);
  return [Math.max(18, Math.min(...midi) - REACH), Math.max(...midi) + REACH];
}
