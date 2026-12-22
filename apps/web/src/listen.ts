import { type AudioInput, measureNoise, type Noise, openInput } from "@bassup/audio";
import processorUrl from "@bassup/audio/processor.js?url&no-inline";
import { detectionRange } from "@bassup/core";
import wasmUrl from "../../../target/wasm32-unknown-unknown/release/bassup_dsp.wasm?url";
import { instrument, setSettings, settings, tuning } from "./settings.ts";

/** Lets the microphone settle, then listens to the room. */
const SETTLE_MS = 500;
const NOISE_MS = 1500;

export interface Listening {
  readonly input: AudioInput;
  readonly noise: Noise;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startListening(
  recordSeconds: number,
  onQuiet: () => void,
): Promise<Listening> {
  const range = detectionRange(instrument(), tuning());
  const input = await openInput({
    wasmUrl,
    processorUrl,
    minHz: range.min,
    maxHz: range.max,
    deviceId: settings.deviceId,
    recordSeconds,
  });
  if (settings.deviceId) setSettings("deviceId", input.deviceId);
  onQuiet();
  await wait(SETTLE_MS);
  const levels: number[] = [];
  const stop = input.onLevel((level) => levels.push(level));
  await wait(NOISE_MS);
  stop();
  const noise = measureNoise(levels);
  input.setGate(noise.gate);
  return { input, noise };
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
