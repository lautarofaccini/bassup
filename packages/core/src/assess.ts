import type { TempoResult } from "./tempo.ts";

/**
 * Finds how far up a ladder the player gets, without asking for every rung.
 * It goes up two at a time while they pass, and then looks in between.
 */
export function createLadder(rungs: number, start: number) {
  /** Every rung below is known. */
  let low = 0;
  /** The lowest one that failed. */
  let high = rungs;
  let next = Math.min(Math.max(0, start), rungs - 1);
  return {
    /** The rung to ask for, or null once the level was found. */
    next: (): number | null => (low < high ? next : null),
    answer(passed: boolean) {
      if (passed) low = next + 1;
      else high = next;
      next = high < rungs ? Math.floor((low + high) / 2) : Math.min(low + 1, rungs - 1);
    },
    /** Rungs known so far. */
    level: () => low,
  };
}

/** Where to start on the next ladder, after how the others went, from 0 to 1. */
export function startingRung(rungs: number, others: readonly number[]): number {
  if (others.length === 0) return Math.min(1, rungs - 1);
  const mean = others.reduce((sum, each) => sum + each, 0) / others.length;
  return Math.min(rungs - 1, Math.floor(mean * rungs));
}

/** A question may be a whole scale: getting it right is not luck. */
const LONG = 5;
const MISSES = 2;

/** How many mistakes a question of this many notes forgives. */
export const forgiven = (notes: number) => (notes >= LONG ? 1 : 0);

/** Whether a rung is passed, as soon as it can be told. */
export function judgeRung(
  answers: readonly boolean[],
  /** Notes of each question. */
  notes: number,
  kind: string,
): boolean | null {
  const right = answers.filter(Boolean).length;
  // By ear there are few options, and guessing would be easy.
  const needed = notes >= LONG ? 2 : kind === "ear" ? 5 : 4;
  if (right >= needed) return true;
  return answers.length - right >= MISSES ? false : null;
}

export const TEMPO_TRIES = 2;
const STEADY = 0.85;
const EXTRA = 0.25;

/** One series on time is enough. A note that rings on may be heard twice. */
export const isOnTime = ({ notes, steady, extra }: TempoResult): boolean =>
  notes.length > 0 && steady >= STEADY * notes.length && extra <= EXTRA * notes.length;
