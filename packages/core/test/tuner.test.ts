import { expect, test } from "vitest";
import { centsFrom, isOutOfTune, midiToHz, stringToTune, tunerRange } from "../src/index.ts";

test("one bad reading does not move the needle", () => {
  const steady = [28.1, 28.1, 40.1, 28.1, 28.1].map((midi) => midiToHz(midi));
  expect(centsFrom(28, steady, 440)).toBeCloseTo(10);
  expect(centsFrom(28, [], 440)).toBeNull();
  expect(centsFrom(69, [442], 442)).toBeCloseTo(0);
});

test("a string is out of tune when several notes agree", () => {
  expect(isOutOfTune([40, 45, 38])).toBe(false);
  expect(isOutOfTune([0, 40, 45, 38, 41])).toBe(true);
  expect(isOutOfTune([40, 45, 0, 41])).toBe(false);
  expect(isOutOfTune([40, -45, 40, -41])).toBe(false);
  expect(isOutOfTune([-40, -45, -38, -41])).toBe(true);
});

test("hears a bass in E while it is tuned down to C", () => {
  const [min, max] = tunerRange([{ midi: 24 }, { midi: 29 }, { midi: 34 }, { midi: 39 }]);
  expect(min).toBeLessThan(22);
  expect(max).toBeGreaterThan(43);
});

test("stays on a string until it is in tune, and then follows the player", () => {
  const strings = [24, 31, 36, 41].map((midi) => ({ midi }));
  expect(stringToTune(strings, 0, [], 28)).toBe(0);
  expect(stringToTune(strings, 0, [0], 24.4)).toBe(0);
  expect(stringToTune(strings, 0, [0], 33)).toBe(1);
  expect(stringToTune(strings, 1, [0, 1], 24.1)).toBe(0);
  expect(stringToTune(strings, 0, [0, 1, 2, 3], 37.4)).toBe(2);
});
