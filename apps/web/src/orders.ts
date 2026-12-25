import { createGesture, GESTURE_PLUCKS, GESTURE_SLOWEST, type Tuning } from "@bassup/core";
import { createSignal, onCleanup } from "solid-js";
import { settings } from "./settings.ts";

/** How long a complete order stays in sight, in milliseconds. */
const SEEN = 1200;

/** Plucks of the order so far, from the second one: one alone may be an answer. */
const [plucks, setPlucks] = createSignal(0);

export { plucks };

/** Listens to the order from the bass. Tells whether a note ends it: never when it is off. */
export function listenOrders(tuning: Tuning): (midi: number, attack: number) => boolean {
  if (!settings.bassControl) return () => false;
  const gesture = createGesture(tuning);
  let timer = 0;
  const clear = () => {
    clearTimeout(timer);
    setPlucks(0);
  };
  onCleanup(clear);
  return (midi, attack) => {
    clear();
    const count = gesture(midi, attack);
    if (count < 2) return false;
    setPlucks(count);
    const isWhole = count === GESTURE_PLUCKS;
    timer = window.setTimeout(clear, isWhole ? SEEN : 1000 * GESTURE_SLOWEST);
    return isWhole;
  };
}
