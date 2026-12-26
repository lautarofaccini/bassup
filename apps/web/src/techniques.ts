import { pitchCurve } from "@bassup/audio";
import {
  type CurveMoment,
  detectionRange,
  findTechniques,
  hzToMidi,
  positionsOf,
  type Technique,
  type TechniqueEvent,
} from "@bassup/core";
import { type HandsFrame, isTapped, seeMove, seeStretch } from "@bassup/vision/move";
import wasmUrl from "../../../target/wasm32-unknown-unknown/release/bassup_dsp.wasm?url";
import type { Listening } from "./listen.ts";
import { instrument, tuning } from "./settings.ts";

/** Below this the pitch is a guess. */
const MIN_CLARITY = 0.65;
/** The same change, seen and heard, in seconds. */
const SAME = 0.15;

export type SeenTechnique = Technique | "tap";

export interface Recognized extends Omit<TechniqueEvent, "technique"> {
  readonly technique: SeenTechnique;
  /** What it was only by its sound. Null when only the camera noticed. */
  readonly heard: Technique | null;
  /** What the camera saw, when it was on. */
  readonly seen?: string | number | null;
}

let dsp: Promise<WebAssembly.Module> | undefined;

/** What the hands did since a moment of the input clock. Null without a recording. */
export async function recognizeSound(
  { input, noise, loudness }: Listening,
  from: number,
): Promise<TechniqueEvent[] | null> {
  const seconds = input.now() - from;
  const recording = await input.recording();
  if (!recording) return null;
  const { samples, sampleRate } = recording;
  const part = samples.subarray(Math.max(0, samples.length - Math.round(seconds * sampleRate)));
  // No room is this quiet: the computer takes the noise away.
  const options = { gate: loudness().gate, suppressed: noise.noise === 0 };
  return findTechniques(await followPitch({ samples: part, sampleRate }), options);
}

/** What the left hand did between two moments of the input clock. */
export async function recognizeBetween(
  { input, noise, loudness }: Listening,
  from: number,
  to: number,
): Promise<TechniqueEvent[] | null> {
  const sound = await input.sound(from, to);
  if (!sound) return null;
  const options = { gate: loudness().gate, suppressed: noise.noise === 0 };
  const events = findTechniques(await followPitch(sound), options);
  return events.map((event) => ({ ...event, at: from + event.at }));
}

export function loadDsp(): Promise<WebAssembly.Module> {
  dsp ??= WebAssembly.compileStreaming(fetch(wasmUrl));
  return dsp;
}

/** What sounds at each moment of a recording. */
export async function followPitch(recording: {
  samples: Float32Array;
  sampleRate: number;
}): Promise<CurveMoment[]> {
  const range = detectionRange(instrument(), tuning());
  const curve = await pitchCurve(await loadDsp(), recording, range);
  return curve.map(({ at, hz, clarity, level }) => ({
    at,
    level,
    midi: hz > 0 && clarity >= MIN_CLARITY ? hzToMidi(hz, tuning().a4Hz) : null,
  }));
}

const placesOf = (pitch: number) => positionsOf(instrument(), tuning(), Math.round(pitch));

/** The sound tells the notes and the camera, with which finger or hand they were made. */
export function addSight(
  heard: readonly TechniqueEvent[],
  notes: readonly { at: number; pitch: number }[],
  frames: readonly HandsFrame[],
): Recognized[] {
  const events = heard.map((event): Recognized => {
    const { technique, at, from, to } = event;
    if (technique === "bend" || technique === "vibrato") {
      // A slow slide of one fret sounds the same as a bend.
      const isFret = technique === "bend" && Math.round(to - from) > 0;
      const slid = isFret ? seeMove(frames, at, placesOf(from), placesOf(to)) : null;
      if (slid?.how === "slide") {
        return { ...event, heard: technique, technique: "slide", seen: slid.how };
      }
      const stretch = seeStretch(frames, at, placesOf(from));
      return { ...event, heard: technique, seen: stretch && Number(stretch.toFixed(2)) };
    }
    const move = seeMove(frames, at, placesOf(from), placesOf(to));
    const fingers = to > from ? "hammer" : "pull";
    const seen = move && ({ slide: "slide", finger: fingers, tap: "tap" } as const)[move.how];
    return { ...event, heard: technique, technique: seen ?? technique, seen: move?.how ?? null };
  });
  // A tap is as loud as a pluck, so it was heard as another note.
  for (const { at, pitch } of notes) {
    if (events.some((event) => Math.abs(event.at - at) < SAME)) continue;
    if (!isTapped(frames, at, placesOf(pitch))) continue;
    events.push({ technique: "tap", at, from: pitch, to: pitch, heard: null, seen: "tap" });
  }
  return events.sort((a, b) => a.at - b.at);
}
