import type { AudioInput, Loudness, Noise } from "@bassup/audio";
import { createSignal } from "solid-js";
import * as v from "valibot";
import { settings } from "./settings.ts";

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

/** Each instrument sounds in its own way through the same microphone. */
const GUITAR = "guitar: ";
const nameOf = ({ hardware }: AudioInput) =>
  settings.instrument === "guitar" ? GUITAR + hardware : hardware;

const [names, setNames] = createSignal(Object.keys(load()));

export const isCalibrated = () =>
  names().some((name) => name.startsWith(GUITAR) === (settings.instrument === "guitar"));

export const recall = (input: AudioInput): Remembered | undefined => load()[nameOf(input)];

export function remember(input: AudioInput, { noise }: Noise, { playing }: Loudness) {
  const name = nameOf(input);
  const { [name]: _, ...others } = load();
  const latest = Object.entries(others).slice(1 - MICROPHONES);
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...Object.fromEntries(latest), [name]: { playing, noise } }),
    );
    setNames((now) => [...now, name]);
  } catch {}
}
