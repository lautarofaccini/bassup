import type { Tuning } from "./instrument.ts";

/** Quick plucks of the highest open string that skip what is asked. */
export const GESTURE_PLUCKS = 3;
/** Seconds between two plucks of a gesture. Real ones took up to 0.47 on the low string. */
const FASTEST = 0.07;
export const GESTURE_SLOWEST = 0.65;

/** Longest wait to know whether a pluck started a gesture. */
export const GESTURE_WAIT = (GESTURE_PLUCKS - 1) * GESTURE_SLOWEST + 0.15;

/** Whether a note may be a part of the order. */
export const isOfGesture = ({ strings }: Tuning, midi: number): boolean =>
  midi === strings.at(-1)?.midi;

/** Tells how many plucks of the order there are so far: with all of them, it is an order. */
export function createGesture(tuning: Tuning) {
  let last = Number.NEGATIVE_INFINITY;
  let count = 0;
  return (midi: number, attack: number): number => {
    const gap = attack - last;
    const goesOn = count > 0 && gap >= FASTEST && gap <= GESTURE_SLOWEST;
    last = attack;
    count = isOfGesture(tuning, midi) ? (goesOn ? count + 1 : 1) : 0;
    const now = count;
    if (count === GESTURE_PLUCKS) count = 0;
    return now;
  };
}
