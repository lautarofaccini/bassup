import type { Step } from "./exercise.ts";
import type { LiveNote } from "./hear-again.ts";
import { pitchClassOf } from "./notation.ts";

/** What each thing costs when looking for the way that explains best what was played. */
const OTHER = 1;
const LOST = 0.9;
const EXTRA = 0.7;
/** The same note this soon is the one before, that is heard again, in seconds. */
const RINGS = 0.25;

export interface WholeResult {
  /** For each step, the number of the note that answers it. Null when none was heard. */
  readonly heard: readonly (number | null)[];
  readonly right: readonly boolean[];
  /** Notes nobody asked for. */
  readonly extra: number;
  /** Steps that were played so far, right or wrong. */
  readonly reached: number;
}

/** In any octave: a phone may miss the lows, and only an octave tells them apart. */
export const isStepNote = ({ pitchClass }: Step, played: number): boolean =>
  pitchClassOf(played) === pitchClass;

/**
 * Compares a series with what was played, without a metronome. A missed note, or one more, does
 * not make the rest wrong: it goes on from the closest place.
 */
export function judgeWhole(steps: readonly Step[], played: readonly LiveNote[]): WholeResult {
  const isRight = (step: number, note: number) => {
    const [asked, heard] = [steps[step], played[note]];
    return asked !== undefined && heard !== undefined && isStepNote(asked, heard.midi);
  };
  const extraCost = (note: number) => {
    const [before, now] = [played[note - 1], played[note]];
    const isSame =
      before !== undefined && now?.midi === before.midi && now.attack - before.attack < RINGS;
    return isSame ? 0 : EXTRA;
  };
  // cost[note][step]: the cheapest way to explain so many notes with so many steps.
  const cost = [[0]];
  for (let step = 1; step <= steps.length; step++) cost[0]?.push(step * LOST);
  const at = (note: number, step: number) => cost[note]?.[step] ?? Number.POSITIVE_INFINITY;
  const pairs = (note: number, step: number) =>
    at(note - 1, step - 1) + (isRight(step - 1, note - 1) ? 0 : OTHER);
  for (let note = 1; note <= played.length; note++) {
    const row = [at(note - 1, 0) + extraCost(note - 1)];
    cost.push(row);
    for (let step = 1; step <= steps.length; step++) {
      row.push(
        Math.min(
          pairs(note, step),
          at(note - 1, step) + extraCost(note - 1),
          (row[step - 1] ?? 0) + LOST,
        ),
      );
    }
  }
  // While it is played, the steps that are left are not lost.
  const last = cost.at(-1) ?? [];
  const reached = last.reduce((best, each, step) => (each < (last[best] ?? 0) ? step : best), 0);

  const heard = steps.map((): number | null => null);
  let extra = 0;
  let [note, step] = [played.length, steps.length];
  while (note > 0 || step > 0) {
    const now = at(note, step);
    if (note > 0 && step > 0 && now === pairs(note, step)) {
      heard[--step] = --note;
    } else if (note > 0 && now === at(note - 1, step) + extraCost(note - 1)) {
      if (extraCost(--note) > 0) extra++;
    } else step--;
  }
  return {
    heard,
    right: heard.map((each, i) => each !== null && isRight(i, each)),
    extra,
    reached,
  };
}

/** Of the usual time between two notes, and its limits in seconds. */
const SILENCE = 4;
const [SHORTEST, LONGEST] = [3, 6];

/** How long a silence means that it ended. */
export function silenceAfter(attacks: readonly number[]): number {
  const gaps = attacks.slice(1).map((at, i) => at - (attacks[i] ?? at));
  const usual = gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? LONGEST;
  return Math.min(LONGEST, Math.max(SHORTEST, SILENCE * usual));
}
