import {
  createGestures,
  GESTURE_PLUCKS,
  GESTURE_SLOWEST,
  type Gesture,
  type GestureStep,
  type Tuning,
} from "@bassup/core";
import { createSignal, onCleanup } from "solid-js";
import { settings } from "./settings.ts";

/** How long a complete order stays in sight, in milliseconds. */
const SEEN = 1200;

/** The order that is being played, from its second pluck: one alone may be an answer. */
const [doing, setDoing] = createSignal<GestureStep | null>(null);

export { doing };

/** Listens to the orders from the bass. Returns null for every note when they are off. */
export function listenOrders(tuning: Tuning): (midi: number, attack: number) => Gesture | null {
  if (!settings.bassControl) return () => null;
  const gestures = createGestures(tuning);
  let timer = 0;
  const clear = () => {
    clearTimeout(timer);
    setDoing(null);
  };
  onCleanup(clear);
  return (midi, attack) => {
    clear();
    const step = gestures(midi, attack);
    if (!step || step.count < 2) return null;
    setDoing(step);
    const isWhole = step.count === GESTURE_PLUCKS;
    timer = window.setTimeout(clear, isWhole ? SEEN : 1000 * GESTURE_SLOWEST);
    return isWhole ? step.gesture : null;
  };
}
