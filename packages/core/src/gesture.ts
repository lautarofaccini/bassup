import type { Tuning } from "./instrument.ts";

export type Gesture = "pause" | "skip";

export const GESTURE_PLUCKS = 3;
/** Seconds between two plucks of a gesture. Real ones took up to 0.47 on the low string. */
const FASTEST = 0.07;
export const GESTURE_SLOWEST = 0.65;

/** Longest wait to know whether a pluck started a gesture. */
export const GESTURE_WAIT = (GESTURE_PLUCKS - 1) * GESTURE_SLOWEST + 0.15;

/** The open strings that give orders: the lowest pauses, the highest skips. */
export function gestureOf({ strings }: Tuning, midi: number): Gesture | null {
  if (midi === strings[0]?.midi) return "pause";
  return midi === strings.at(-1)?.midi ? "skip" : null;
}

export interface GestureStep {
  readonly gesture: Gesture;
  /** Plucks so far: with all of them, it is an order. */
  readonly count: number;
}

/** Three quick plucks of one of those strings are an order. */
export function createGestures(tuning: Tuning) {
  let midi = -1;
  let last = Number.NEGATIVE_INFINITY;
  let count = 0;
  return (played: number, attack: number): GestureStep | null => {
    const gap = attack - last;
    count = played === midi && gap >= FASTEST && gap <= GESTURE_SLOWEST ? count + 1 : 1;
    midi = played;
    last = attack;
    const gesture = gestureOf(tuning, played);
    const step = gesture && { gesture, count };
    if (count === GESTURE_PLUCKS) count = 0;
    return step;
  };
}
