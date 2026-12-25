import {
  type AudioInput,
  CALIBRATION_NOTES,
  followLoudness,
  isDesktop,
  type Loudness,
  measureNoise,
  measurePlaying,
  type Noise,
  openInput,
  openNativeInput,
  realPlucks,
  stillApplies,
  watchUnheard,
} from "@bassup/audio";
import processorUrl from "@bassup/audio/processor.js?url&no-inline";
import { detectionRange, midiToHz, tunerRange } from "@bassup/core";
import { createSignal } from "solid-js";
import wasmUrl from "../../../target/wasm32-unknown-unknown/release/bassup_dsp.wasm?url";
import { recall, remember } from "./calibration.ts";
import { isSounding } from "./cues.ts";
import { instrument, setSettings, settings, tuning } from "./settings.ts";

/** Lets the microphone settle, then listens to the room. */
const SETTLE_MS = 500;
const NOISE_MS = 1500;
/** Enough when it already knows how loud the player sounds. */
const SHORT_NOISE_MS = 700;
/** Level reports in a row, 43 ms each, that count as muted strings. */
const STILL_REPORTS = 3;
/** With constant noise the strings never look muted: goes on anyway. */
const STILL_TIMEOUT = 4;

export interface Listening {
  readonly input: AudioInput;
  readonly noise: Noise;
  /** Follows the player, so it may change. */
  readonly loudness: () => Loudness;
}

export interface ListeningSteps {
  /** The input is open: from now on it can be closed. */
  onOpen(input: AudioInput): void;
  onQuiet(): void;
  /** Waits for the player to pluck a few notes. */
  onPlay(heard: number, input: AudioInput, gate: number): void;
  /** What it remembered does not work: it has to measure again. */
  onUnheard(): void;
}

export interface ListeningOptions {
  readonly recordSeconds: number;
  /** Keeps the latest sound, to look at it while it is played. */
  readonly loops?: boolean;
  /** Always asks for a few notes, and keeps the result until the end. */
  readonly fixed: boolean;
  /** Asks for a few notes even if it remembers this microphone. */
  readonly again: boolean;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(
  minHz: number,
  maxHz: number,
  recordSeconds: number,
  loops = false,
): Promise<AudioInput> {
  const input = await (isDesktop() ? openNativeInput : openInput)({
    wasmUrl,
    processorUrl,
    minHz,
    maxHz,
    deviceId: settings.deviceId,
    recordSeconds,
    loops,
  });
  if (settings.deviceId) setSettings("deviceId", input.deviceId);
  return input;
}

export function openTuner(): Promise<AudioInput> {
  const [low, high] = tunerRange(tuning().strings);
  return open(midiToHz(low, settings.a4Hz), midiToHz(high, settings.a4Hz), 0);
}

export async function startListening(
  { recordSeconds, loops, fixed, again }: ListeningOptions,
  steps: ListeningSteps,
): Promise<Listening> {
  const range = detectionRange(instrument(), tuning());
  const input = await open(range.min, range.max, recordSeconds, loops);
  steps.onOpen(input);
  const before = fixed || again ? undefined : recall(input);
  if (!before) steps.onQuiet();
  await wait(SETTLE_MS);
  if (before) {
    const noise = await listenToRoom(input, SHORT_NOISE_MS);
    if (stillApplies(noise, before)) {
      const listening = follow(input, noise, measurePlaying(noise, [before.playing]));
      watch(listening, steps.onUnheard);
      return listening;
    }
    steps.onQuiet();
  }
  const noise = await listenToRoom(input, NOISE_MS);
  input.setGate(noise.gate);
  const loudness = measurePlaying(noise, await plucks(input, noise.gate, steps));
  remember(input, noise, loudness);
  input.setGate(loudness.gate);
  const listening = fixed
    ? { input, noise, loudness: () => loudness }
    : follow(input, noise, loudness);
  await new Promise<void>((resolve) => whenStill(listening, resolve));
  return listening;
}

async function listenToRoom(input: AudioInput, ms: number): Promise<Noise> {
  const levels: number[] = [];
  const stop = input.onLevel((level) => levels.push(level));
  await wait(ms);
  stop();
  return measureNoise(levels);
}

/** The player may turn the volume, or move the microphone, at any time. */
function follow(input: AudioInput, noise: Noise, start: Loudness): Listening {
  const [loudness, setLoudness] = createSignal(start);
  const next = followLoudness(noise, start);
  input.setGate(start.gate);
  input.onNote(({ level }) => {
    if (isSounding()) return;
    const changed = next(level);
    if (!changed) return;
    setLoudness(changed);
    input.setGate(changed.gate);
    remember(input, noise, changed);
  });
  return { input, noise, loudness };
}

function watch({ input, noise }: Listening, onUnheard: () => void) {
  const isUnheard = watchUnheard(noise, input.now());
  const stop = () => {
    stopNotes();
    stopReadings();
  };
  const stopNotes = input.onNote(() => {
    if (!isSounding()) stop();
  });
  const stopReadings = input.onReading((reading) => {
    if (isSounding() || !isUnheard(reading, input.now())) return;
    stop();
    onUnheard();
  });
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
export function whenStill(
  { input, loudness }: Listening,
  done: () => void,
  longest = STILL_TIMEOUT,
): () => void {
  let calm = 0;
  const cancel = () => {
    clearTimeout(timer);
    stop();
  };
  const end = () => {
    cancel();
    done();
  };
  // By the clock of the system: the input may have stopped.
  const timer = setTimeout(end, 1000 * longest);
  const stop = input.onLevel((level) => {
    calm = level < loudness().still ? calm + 1 : 0;
    if (calm >= STILL_REPORTS) end();
  });
  return cancel;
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
