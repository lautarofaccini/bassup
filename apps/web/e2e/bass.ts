import { writeFileSync } from "node:fs";
import { encodeWav } from "@bassup/audio";
import { midiToHz } from "@bassup/core";
import type { Page } from "@playwright/test";

const RATE = 48_000;

/** A test cannot choose a folder in the window of the system. */
export const saveInDownloads = (page: Page) =>
  page.addInitScript(() => Object.assign(window, { showDirectoryPicker: undefined }));

interface Pluck {
  at: number;
  /** Null for a muted hit. */
  midi: number | null;
  /** Seconds that it rings. */
  length?: number;
  /** Another note in the middle, without a new pluck. */
  hammer?: number;
  /** When it comes, in seconds from the pluck. By default, halfway. */
  hammerAt?: number;
  /** A strum has many at once. */
  volume?: number;
}

/** The strings of a chord, one after the other or almost at once, until they are muted. */
export const chord = (at: number, midis: readonly number[], apart: number, length: number) =>
  midis.map(
    (midi, i): Pluck => ({
      at: at + i * apart,
      midi,
      length: length - i * apart,
      volume: 0.12,
    }),
  );

/** What the app needs to hear before it starts asking. */
export const CALIBRATION: Pluck[] = [3, 4.2, 5.4].map((at) => ({ at, midi: 33 }));

/** Writes a WAV with plucked notes for Chrome's fake microphone, which loops it. */
export function writeBass(path: string, notes: Pluck[], seconds: number) {
  const samples = new Float32Array(seconds * RATE);
  let noise = 1;
  for (const { at, midi, length = 0.9, hammer = midi ?? 0, ...note } of notes) {
    const { hammerAt = length / 2, volume = 0.2 } = note;
    const start = Math.round(at * RATE);
    if (midi === null) {
      // A muted string thuds: it has little over 1 kHz.
      let thud = 0;
      for (let i = 0; i < 0.06 * RATE; i++) {
        noise = (noise * 16807) % 2147483647;
        thud += 0.12 * (noise / 1073741823.5 - 1 - thud);
        samples[start + i] = Math.exp(-i / (0.008 * RATE)) * thud;
      }
      continue;
    }
    let turns = 0;
    for (let i = 0; i < length * RATE && start + i < samples.length; i++) {
      const t = i / RATE;
      turns += midiToHz(t < hammerAt ? midi : hammer) / RATE;
      const fade = Math.min(1, (length - t) / 0.05);
      let x = 0;
      for (let k = 1; k <= 8; k++) {
        x += (Math.sin(2 * Math.PI * k * turns) * Math.exp((-(1 + k) * t * 0.9) / length)) / k;
      }
      samples[start + i] = (samples[start + i] ?? 0) + volume * fade * x;
    }
  }
  writeFileSync(path, Buffer.from(encodeWav(samples, RATE)));
}
