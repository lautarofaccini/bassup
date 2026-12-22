import type { Tuning } from "./instrument.ts";

export type Gesture = "pause" | "skip";

const PLUCKS = 3;
/** Seconds between two plucks of a gesture. No exercise repeats a note. */
const FASTEST = 0.07;
const SLOWEST = 0.45;

/** Longest wait to know whether a pluck started a gesture. */
export const GESTURE_WAIT = (PLUCKS - 1) * SLOWEST + 0.15;

/** The open strings that give orders: the lowest pauses, the highest skips. */
export function gestureOf({ strings }: Tuning, midi: number): Gesture | null {
  if (midi === strings[0]?.midi) return "pause";
  return midi === strings.at(-1)?.midi ? "skip" : null;
}

/** Three quick plucks of one of those strings are an order. */
export function createGestures(tuning: Tuning) {
  let midi = -1;
  let last = Number.NEGATIVE_INFINITY;
  let count = 0;
  return (played: number, attack: number): Gesture | null => {
    const gap = attack - last;
    count = played === midi && gap >= FASTEST && gap <= SLOWEST ? count + 1 : 1;
    midi = played;
    last = attack;
    if (count < PLUCKS) return null;
    count = 0;
    return gestureOf(tuning, played);
  };
}
