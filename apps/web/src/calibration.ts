import type { AudioInput, Loudness, Noise } from "@bassup/audio";
import { createSignal } from "solid-js";
import * as v from "valibot";

/** How loud the player sounded through each microphone. Stays on this device. */
const KEY = "bassup.calibration";
const MICROPHONES = 8;

const schema = v.record(v.string(), v.object({ playing: v.number(), noise: v.number() }));

export type Remembered = v.InferOutput<typeof schema>[string];

function load() {
  try {
    const saved = v.safeParse(schema, JSON.parse(localStorage.getItem(KEY) ?? "{}"));
    if (saved.success) return saved.output;
  } catch {}
  return {};
}

const [isCalibrated, setIsCalibrated] = createSignal(Object.keys(load()).length > 0);

export { isCalibrated };

export const recall = (input: AudioInput): Remembered | undefined => load()[input.hardware];

export function remember({ hardware }: AudioInput, { noise }: Noise, { playing }: Loudness) {
  const { [hardware]: _, ...others } = load();
  const latest = Object.entries(others).slice(1 - MICROPHONES);
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...Object.fromEntries(latest), [hardware]: { playing, noise } }),
    );
    setIsCalibrated(true);
  } catch {}
}
