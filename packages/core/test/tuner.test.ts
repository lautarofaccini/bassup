import { expect, test } from "vitest";
import {
  centsFrom,
  createStringFollower,
  isOutOfTune,
  stringToTune,
  tunerRange,
} from "../src/index.ts";

test("one bad reading does not move the needle", () => {
  expect(centsFrom(28, [28.1, 28.1, 40.1, 28.1, 28.1])).toBeCloseTo(10);
  expect(centsFrom(28, [])).toBeNull();
});

test("a low string that loses its lowest part is still the same string", () => {
  const string = createStringFollower();
  expect(string.read(39.5)).toBe(39.5);
  string.pluck(27.55);
  // What the phone of the owner heard while the open E rang.
  expect([27.56, 27.54, 39.56, 39.49, 46.5].map(string.read)).toEqual([
    27.56,
    27.54,
    expect.closeTo(27.56),
    expect.closeTo(27.49),
    expect.closeTo(27.5),
  ]);
  // Something else, and the string while the peg turns.
  expect(string.read(33.2)).toBeNull();
  expect([28.2, 28.9, 41.6].map(string.read).at(-1)).toBeCloseTo(29.6);
  string.pluck(33);
  expect(string.read(45.05)).toBeCloseTo(33.05);
});

test("a harmonic that is heard later does not change the string", () => {
  const string = createStringFollower();
  string.pluck(27.55);
  string.read(27.55);
  string.settle(39.55);
  expect(string.read(39.55)).toBeCloseTo(27.55);
  expect(string.pluck(39.55, false)).toBe(false);
  expect(string.read(39.55)).toBeCloseTo(27.55);
  // Also when it was read before the note was known.
  const late = createStringFollower();
  late.read(27.55);
  late.pluck(27.55);
  late.settle(39.55);
  expect(late.read(39.55)).toBeCloseTo(27.55);
  // It was plucked: on a guitar, the highest string is two octaves over the lowest.
  expect(string.pluck(51.5, true)).toBe(true);
  expect(string.read(51.5)).toBe(51.5);
  // The first guess was wrong: nothing sounded there.
  const wrong = createStringFollower();
  wrong.pluck(28);
  wrong.settle(40);
  expect(wrong.read(40.02)).toBeCloseTo(40.02);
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
