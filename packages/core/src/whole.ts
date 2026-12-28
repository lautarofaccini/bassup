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

/** How to tell what a note and a step cost. */
function pricesOf(steps: readonly Step[], played: readonly LiveNote[]) {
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
  return { isRight, extraCost };
}

/** costs[note][step]: the cheapest way to explain so many notes with so many steps. */
function costsOf(steps: readonly Step[], played: readonly LiveNote[]): number[][] {
  const { isRight, extraCost } = pricesOf(steps, played);
  const costs = [Array.from({ length: steps.length + 1 }, (_, step) => step * LOST)];
  for (let note = 1; note <= played.length; note++) {
    const above = costs[note - 1] ?? [];
    const row = [(above[0] ?? 0) + extraCost(note - 1)];
    costs.push(row);
    for (let step = 1; step <= steps.length; step++) {
      row.push(
        Math.min(
          (above[step - 1] ?? 0) + (isRight(step - 1, note - 1) ? 0 : OTHER),
          (above[step] ?? 0) + extraCost(note - 1),
          (row[step - 1] ?? 0) + LOST,
        ),
      );
    }
  }
  return costs;
}

/**
 * Compares a series with what was played, without a metronome. A missed note, or one more, does
 * not make the rest wrong: it goes on from the closest place.
 */
export function judgeWhole(steps: readonly Step[], played: readonly LiveNote[]): WholeResult {
  const { isRight, extraCost } = pricesOf(steps, played);
  const cost = costsOf(steps, played);
  const at = (note: number, step: number) => cost[note]?.[step] ?? Number.POSITIVE_INFINITY;
  const pairs = (note: number, step: number) =>
    at(note - 1, step - 1) + (isRight(step - 1, note - 1) ? 0 : OTHER);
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

/** Leaving out what was played before or after costs a little: once, whatever it is. */
const APART = 0.2;
/** A try has at least this part of the notes of the series. */
const A_TRY = 0.5;

/**
 * Who starts again, or goes on playing after the end, is judged by the best time that they
 * went through the series: from which note, and up to which one.
 */
export function bestTry(steps: readonly Step[], played: readonly LiveNote[]): [number, number] {
  const least = Math.max(1, Math.floor(A_TRY * steps.length));
  let best: [number, number] = [0, played.length];
  let cheapest = Number.POSITIVE_INFINITY;
  for (let from = 0; from <= played.length - least; from++) {
    const costs = costsOf(steps, played.slice(from));
    for (let count = least; count < costs.length; count++) {
      const to = from + count;
      const cost =
        (costs[count]?.at(-1) ?? 0) + (from > 0 ? APART : 0) + (to < played.length ? APART : 0);
      if (cost >= cheapest - 1e-9) continue;
      cheapest = cost;
      best = [from, to];
    }
  }
  return best;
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
