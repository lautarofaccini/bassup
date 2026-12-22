import { writeFileSync } from "node:fs";
import { encodeWav } from "@bassup/audio";
import { midiToHz } from "@bassup/core";

const RATE = 48_000;

interface Pluck {
  at: number;
  midi: number;
  /** Seconds that it rings. */
  length?: number;
}

/** What the app needs to hear before it starts asking. */
export const CALIBRATION: Pluck[] = [3, 4.2, 5.4].map((at) => ({ at, midi: 33 }));

/** Writes a WAV with plucked notes for Chrome's fake microphone, which loops it. */
export function writeBass(path: string, notes: Pluck[], seconds: number) {
  const samples = new Float32Array(seconds * RATE);
  for (const { at, midi, length = 0.9 } of notes) {
    const start = Math.round(at * RATE);
    for (let i = 0; i < length * RATE && start + i < samples.length; i++) {
      const t = i / RATE;
      const fade = Math.min(1, (length - t) / 0.05);
      let x = 0;
      for (let k = 1; k <= 8; k++) {
        x +=
          (Math.sin(2 * Math.PI * k * midiToHz(midi) * t) *
            Math.exp((-(1 + k) * t * 0.9) / length)) /
          k;
      }
      samples[start + i] = 0.2 * fade * x;
    }
  }
  writeFileSync(path, Buffer.from(encodeWav(samples, RATE)));
}
