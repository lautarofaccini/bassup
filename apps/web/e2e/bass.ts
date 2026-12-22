import { writeFileSync } from "node:fs";
import { encodeWav } from "@bassup/audio";
import { midiToHz } from "@bassup/core";

const RATE = 48_000;

/** Writes a WAV with plucked notes for Chrome's fake microphone, which loops it. */
export function writeBass(path: string, notes: { at: number; midi: number }[], seconds: number) {
  const samples = new Float32Array(seconds * RATE);
  for (const { at, midi } of notes) {
    const start = Math.round(at * RATE);
    for (let i = 0; i < 0.9 * RATE && start + i < samples.length; i++) {
      const t = i / RATE;
      const fade = Math.min(1, (0.9 - t) / 0.05);
      let x = 0;
      for (let k = 1; k <= 8; k++) {
        x += (Math.sin(2 * Math.PI * k * midiToHz(midi) * t) * Math.exp(-(1 + k) * t)) / k;
      }
      samples[start + i] = 0.2 * fade * x;
    }
  }
  writeFileSync(path, Buffer.from(encodeWav(samples, RATE)));
}
