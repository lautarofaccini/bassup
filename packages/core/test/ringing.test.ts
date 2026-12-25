import { expect, test } from "vitest";
import { AFTER_PICK, BEFORE_PICK, midiToHz, pluckedNote } from "../src/index.ts";

const RATE = 16_000;
const NECK = Array.from({ length: 47 }, (_, i) => 40 + i);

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

const plucked = (samples: Float32Array, at: number) => {
  const piece = ([from, to]: readonly [number, number]) =>
    samples.subarray((at + from) * RATE, (at + to) * RATE);
  return pluckedNote(piece(BEFORE_PICK), piece(AFTER_PICK), RATE, 440, NECK);
};

test("tells which string of a chord was picked, while the others ring", () => {
  for (const chord of [
    [40, 47, 52, 55, 59, 64],
    [45, 52, 57, 60, 64],
    [41, 48, 53, 57, 60, 65],
    [43, 47, 50, 55, 59, 67],
  ]) {
    const strings = chord.map((midi, i) => ({ midi, at: 0.3 + i * 0.7 }));
    const samples = ringing(strings, 5);
    expect(strings.map(({ at }) => plucked(samples, at))).toEqual(chord);
    // Nothing was picked in between.
    expect(strings.map(({ at }) => plucked(samples, at + 0.35))).toEqual(chord.map(() => null));
  }
});
