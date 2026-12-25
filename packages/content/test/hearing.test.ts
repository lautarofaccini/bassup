import {
  AFTER_PICK,
  BEFORE_PICK,
  clearPart,
  createHearing,
  gotLouder,
  midiToHz,
  silentNotes,
  startedNote,
} from "@bassup/core";
import { expect, test } from "vitest";
import { HEARING } from "../src/hearing.ts";

const RATE = 16_000;
const NECK = Array.from({ length: 47 }, (_, i) => 40 + i);
const hearing = createHearing(HEARING);

/** Strings that start at some moment and keep ringing. */
function ringing(strings: readonly { midi: number; at: number }[], seconds: number) {
  return Float32Array.from({ length: seconds * RATE }, (_, i) =>
    strings.reduce((sum, { midi, at }) => {
      const t = i / RATE - at;
      if (t < 0) return sum;
      let x = 0;
      for (let k = 1; k <= 8; k++) {
        const fades = Math.exp((-t * (1 + 0.25 * k)) / 2.5);
        x += (Math.sin(2 * Math.PI * k * midiToHz(midi) * t) * fades) / k;
      }
      return sum + 0.1 * x;
    }, 0),
  );
}

const around =
  (samples: Float32Array, at: number) =>
  ([from, to]: readonly [number, number]) =>
    samples.subarray((at + from) * RATE, (at + to) * RATE);

const CHORDS = [
  [40, 47, 52, 55, 59, 64],
  [45, 52, 57, 60, 64],
  [41, 48, 53, 57, 60, 65],
  [43, 47, 50, 55, 59, 67],
];

test("tells which string of a chord was picked, while the others ring", () => {
  for (const chord of CHORDS) {
    const strings = chord.map((midi, i) => ({ midi, at: 0.3 + i * 0.7 }));
    const samples = ringing(strings, 5);
    const picked = strings.map(({ at }) => {
      const piece = around(samples, at);
      return startedNote(hearing(piece(BEFORE_PICK), piece(AFTER_PICK), RATE, 440), NECK);
    });
    expect(picked).toEqual(chord);
    // Nothing was picked in between.
    for (const { at } of strings) {
      const piece = around(samples, at + 0.35);
      expect(gotLouder(piece(BEFORE_PICK), piece(AFTER_PICK))).toBe(false);
    }
  }
});

test("tells which string of a chord did not sound", () => {
  for (const chord of CHORDS) {
    for (const [silent, midi] of chord.entries()) {
      // Another string has the same note, higher or lower: it hides it.
      if (chord.some((other) => other !== midi && (other - midi) % 12 === 0)) continue;
      const strings = chord.flatMap((each, i) => (i === silent ? [] : { midi: each, at: 0.3 }));
      const piece = around(ringing(strings, 1), 0.3);
      const heard = hearing(piece(BEFORE_PICK), piece(clearPart()), RATE, 440);
      expect(heard && silentNotes(heard, chord)).toEqual([silent]);
    }
  }
});

test("the sound of silence has no notes", () => {
  const silence = new Float32Array(4000);
  expect(hearing(silence, silence, RATE, 440)).toBeNull();
  expect(startedNote(null, NECK)).toBeNull();
});
