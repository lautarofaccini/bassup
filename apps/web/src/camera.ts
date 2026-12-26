import { createSignal } from "solid-js";
import { setSettings, settings } from "./settings.ts";
import type { Sight } from "./sight.ts";

const [sight, setSight] = createSignal<Sight | null>(null);

/** The camera of what is being played now, if the player wants one. */
export { sight };

/** The setting that opened it: the tests have their own. */
let chosen: "camera" | "filmsTests" = "camera";

/** Opens it when the player chose it. The practice does not wait for it. Returns how to close it. */
export function useCamera(
  now: () => number,
  seconds: number,
  hands: 1 | 2 = 1,
  choice: "camera" | "filmsTests" = "camera",
): () => void {
  if (!settings[choice]) return () => {};
  chosen = choice;
  let closed = false;
  // Only who uses the camera downloads what it needs.
  import("./sight.ts")
    .then(({ openSight }) => {
      if (!closed) setSight(openSight(now, seconds, hands));
    })
    .catch(console.warn);
  return () => {
    closed = true;
    closeSight();
  };
}

function closeSight() {
  sight()?.close();
  setSight(null);
}

/** The player does not want it: it stays off until it is chosen again in the gear. */
export function turnCameraOff() {
  setSettings(chosen, false);
  closeSight();
}
