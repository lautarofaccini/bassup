import { chooseNotes, hearLine, midiToHz, TAKE_RATE } from "@bassup/core";
import { expect, test } from "vitest";
import { BASS_HEARING } from "../src/bass-hearing.ts";

/** Strings that are plucked and keep ringing, with a bit of noise. */
function ringing(notes: readonly { midi: number; at: number }[], seconds: number) {
  let dice = 7;
  return Float32Array.from({ length: seconds * TAKE_RATE }, (_, i) => {
    dice = (dice * 16_807) % 2_147_483_647;
    let sum = 0.0002 * (dice / 2_147_483_647 - 0.5);
    for (const { midi, at } of notes) {
      const t = i / TAKE_RATE - at;
      if (t < 0) continue;
      for (let k = 1; k <= 12; k++) {
        const fades = Math.min(1, t / 0.003) * Math.exp(-t * (1 + 0.12 * k));
        const shape = Math.sin(Math.PI * k * 0.2) / k;
        sum += 0.1 * shape * fades * Math.sin(2 * Math.PI * k * midiToHz(midi) * t);
      }
    }
    return sum;
  });
}

test("hears the notes of a bass, also those plucked while others ring", async () => {
  const notes = [28, 33, 40, 35, 38, 43].map((midi, i) => ({ midi, at: 0.4 + 0.35 * i }));
  const heard = chooseNotes(
    await hearLine(
      BASS_HEARING,
      { samples: ringing(notes, 3), sampleRate: TAKE_RATE },
      { lowest: 28, highest: 67, a4Hz: 440 },
    ),
  );
  for (const { midi, at } of notes) {
    expect(heard.some((each) => each.midi === midi && Math.abs(each.at - at) < 0.05)).toBe(true);
  }
  // Drawn strings beat against each other, and one may seem to be plucked again.
  expect(heard.length).toBeLessThanOrEqual(notes.length + 1);
}, 30_000);

test("hears nothing in a silent room", async () => {
  const heard = await hearLine(
    BASS_HEARING,
    { samples: ringing([], 2), sampleRate: TAKE_RATE },
    { lowest: 28, highest: 67, a4Hz: 440 },
  );
  expect(chooseNotes(heard)).toEqual([]);
}, 30_000);
