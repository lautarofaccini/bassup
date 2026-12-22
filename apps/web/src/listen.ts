import {
  type AudioInput,
  CALIBRATION_NOTES,
  isDesktop,
  type Loudness,
  measureNoise,
  measurePlaying,
  type Noise,
  openInput,
  openNativeInput,
  realPlucks,
} from "@bassup/audio";
import processorUrl from "@bassup/audio/processor.js?url&no-inline";
import { detectionRange, midiToHz, tunerRange } from "@bassup/core";
import wasmUrl from "../../../target/wasm32-unknown-unknown/release/bassup_dsp.wasm?url";
import { instrument, setSettings, settings, tuning } from "./settings.ts";

/** Lets the microphone settle, then listens to the room. */
const SETTLE_MS = 500;
const NOISE_MS = 1500;
/** Level reports in a row, 43 ms each, that count as muted strings. */
const STILL_REPORTS = 3;
/** With constant noise the strings never look muted: goes on anyway. */
const STILL_TIMEOUT = 8;

export interface Listening {
  readonly input: AudioInput;
  readonly noise: Noise;
  readonly loudness: Loudness;
}

export interface ListeningSteps {
  /** The input is open: from now on it can be closed. */
  onOpen(input: AudioInput): void;
  onQuiet(): void;
  /** Waits for the player to pluck a few notes. */
  onPlay(heard: number, input: AudioInput, gate: number): void;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(minHz: number, maxHz: number, recordSeconds: number): Promise<AudioInput> {
  const input = await (isDesktop() ? openNativeInput : openInput)({
    wasmUrl,
    processorUrl,
    minHz,
    maxHz,
    deviceId: settings.deviceId,
    recordSeconds,
  });
  if (settings.deviceId) setSettings("deviceId", input.deviceId);
  return input;
}

export function openTuner(): Promise<AudioInput> {
  const [low, high] = tunerRange(tuning().strings);
  return open(midiToHz(low, settings.a4Hz), midiToHz(high, settings.a4Hz), 0);
}

export async function startListening(
  recordSeconds: number,
  steps: ListeningSteps,
): Promise<Listening> {
  const range = detectionRange(instrument(), tuning());
  const input = await open(range.min, range.max, recordSeconds);
  steps.onOpen(input);
  steps.onQuiet();
  await wait(SETTLE_MS);
  const levels: number[] = [];
  const stop = input.onLevel((level) => levels.push(level));
  await wait(NOISE_MS);
  stop();
  const noise = measureNoise(levels);
  input.setGate(noise.gate);
  const loudness = measurePlaying(noise, await plucks(input, noise.gate, steps));
  input.setGate(loudness.gate);
  const listening = { input, noise, loudness };
  await new Promise<void>((resolve) => whenStill(listening, resolve));
  return listening;
}

/** Levels of the first notes that sound like real plucks. */
function plucks(input: AudioInput, gate: number, { onPlay }: ListeningSteps): Promise<number[]> {
  onPlay(0, input, gate);
  const levels: number[] = [];
  return new Promise((resolve) => {
    const stop = input.onNote(({ level }) => {
      levels.push(level);
      const heard = realPlucks(levels).length;
      onPlay(heard, input, gate);
      if (heard < CALIBRATION_NOTES) return;
      stop();
      resolve(levels);
    });
  });
}

/** Calls back once the strings are muted. Returns how to cancel. */
export function whenStill({ input, loudness }: Listening, done: () => void): () => void {
  const start = input.now();
  let calm = 0;
  const stop = input.onLevel((level) => {
    calm = level < loudness.still ? calm + 1 : 0;
    if (calm < STILL_REPORTS && input.now() - start < STILL_TIMEOUT) return;
    stop();
    done();
  });
  return stop;
}

/** Keeps the screen on: nobody touches it while playing. Returns how to stop. */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | undefined;
  let done = false;
  const request = async () => {
    if (done || document.hidden) return;
    try {
      lock = await navigator.wakeLock.request("screen");
      if (done) await lock.release();
    } catch {} // Not supported or low battery: practice goes on.
  };
  void request();
  document.addEventListener("visibilitychange", request);
  return () => {
    done = true;
    document.removeEventListener("visibilitychange", request);
    void lock?.release();
  };
}
