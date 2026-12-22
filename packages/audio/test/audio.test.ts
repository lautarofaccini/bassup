import { expect, test } from "vitest";
import { encodeWav, measureNoise, measurePlaying, realPlucks, soundWasLost } from "../src/index.ts";

test("the gate follows the usual noise, not a single knock", () => {
  const quiet = Array.from({ length: 30 }, () => 0.004);
  expect(measureNoise([...quiet, 0.9]).gate).toBeCloseTo(0.01);
});

test("the gate stays within limits", () => {
  expect(measureNoise([])).toEqual({ noise: 0, gate: 0.0015 });
  expect(measureNoise([0.5])).toEqual({ noise: 0.5, gate: 0.1 });
});

test("notices lost sound, but not the usual drift", () => {
  const before = { gaps: 1, lostMs: 400 };
  expect(soundWasLost(before, { gaps: 1, lostMs: 420 })).toBe(false);
  expect(soundWasLost(before, { gaps: 2, lostMs: 400 })).toBe(true);
  expect(soundWasLost(before, { gaps: 1, lostMs: 500 })).toBe(true);
  expect(soundWasLost({ gaps: 0, lostMs: null }, { gaps: 0, lostMs: null })).toBe(false);
});

test("writes a valid WAV and clips instead of wrapping", () => {
  const view = new DataView(encodeWav(new Float32Array([0, 0.5, 2, -2]), 48_000));
  expect(view.byteLength).toBe(52);
  expect(view.getUint32(24, true)).toBe(48_000);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + 2 * i, true))).toEqual([
    0, 16384, 32767, -32767,
  ]);
});

test("finger noise passes neither as a pluck nor over the gate", () => {
  // Levels from a real bass through an amp and the microphone of a PC.
  const levels = [0.75, 0.0208, 0.608, 0.0115, 0.3302];
  expect(realPlucks(levels)).toEqual([0.75, 0.608, 0.3302]);
  const { playing, gate, still, noisy } = measurePlaying(measureNoise([0.00328]), levels);
  expect(noisy).toBe(false);
  expect(playing).toBe(0.608);
  expect(gate).toBeCloseTo(0.12, 2);
  expect(still).toBeCloseTo(0.06, 2);
});

test("a noisy room keeps the gate over the noise", () => {
  const { gate, still, noisy } = measurePlaying(measureNoise([0.03]), [0.1, 0.1, 0.1]);
  expect(noisy).toBe(true);
  expect(gate).toBeCloseTo(0.075);
  expect(still).toBeGreaterThan(0.03);
  expect(still).toBeLessThan(gate);
});
