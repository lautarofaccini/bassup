import { expect, test } from "vitest";
import { encodeWav, measureNoise } from "../src/index.ts";

test("the gate follows the usual noise, not a single knock", () => {
  const quiet = Array.from({ length: 30 }, () => 0.004);
  expect(measureNoise([...quiet, 0.9]).gate).toBeCloseTo(0.01);
});

test("the gate stays within limits", () => {
  expect(measureNoise([])).toEqual({ noise: 0, gate: 0.0015, loud: false });
  expect(measureNoise([0.5])).toEqual({ noise: 0.5, gate: 0.1, loud: true });
});

test("writes a valid WAV and clips instead of wrapping", () => {
  const view = new DataView(encodeWav(new Float32Array([0, 0.5, 2, -2]), 48_000));
  expect(view.byteLength).toBe(52);
  expect(view.getUint32(24, true)).toBe(48_000);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + 2 * i, true))).toEqual([
    0, 16384, 32767, -32767,
  ]);
});
