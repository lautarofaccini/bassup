import { expect, test } from "vitest";
import {
  createSteadyNeck,
  findNeck,
  type NeckMarks,
  type Picture,
  type Point,
} from "../src/index.ts";
import { drawNeck } from "./draw-neck.ts";

/** Like a player in front of a webcam. */
const marks: NeckMarks = {
  nutLow: { x: 0.91, y: 0.455 },
  nutHigh: { x: 0.927, y: 0.518 },
  twelveLow: { x: 0.474, y: 0.735 },
  twelveHigh: { x: 0.495, y: 0.83 },
};
const CORNERS = ["nutLow", "nutHigh", "twelveLow", "twelveHigh"] as const;
const moved = (by: (point: Point) => Point): NeckMarks => ({
  nutLow: by(marks.nutLow),
  nutHigh: by(marks.nutHigh),
  twelveLow: by(marks.twelveLow),
  twelveHigh: by(marks.twelveHigh),
});
/** Pixels between where the farthest corner is and where it was found. */
const error = (picture: Picture, real: NeckMarks, strings: number) => {
  const found = findNeck(picture, strings, 20);
  if (!found) return Number.POSITIVE_INFINITY;
  return Math.max(
    ...CORNERS.map((corner) =>
      Math.hypot(
        (found.marks[corner].x - real[corner].x) * picture.width,
        (found.marks[corner].y - real[corner].y) * picture.height,
      ),
    ),
  );
};

test.each([
  ["to the right", marks, 4],
  ["to the left", moved(({ x, y }) => ({ x: 1 - x, y })), 4],
  ["farther", moved(({ x, y }) => ({ x: 0.2 + 0.7 * x, y: 0.1 + 0.7 * y })), 4],
  ["with the nut out of sight", moved(({ x, y }) => ({ x: x + 0.12, y })), 4],
  ["with five strings", marks, 5],
])("finds a neck %s", (_, real, strings) => {
  // A fret is 25 pixels or more.
  expect(error(drawNeck(real, strings), real, strings)).toBeLessThan(6);
});

test("finds it with a hand over some of the dots", () => {
  const picture = drawNeck(marks, 4);
  const data = new Uint8Array(picture.data);
  for (let y = 380; y < 620; y++) data.fill(190, y * 1280 + 820, y * 1280 + 960);
  expect(error({ ...picture, data }, marks, 4)).toBeLessThan(6);
});

test("does not see a neck where there is none", () => {
  const size = { width: 1280, height: 720 };
  expect(findNeck({ ...size, data: new Uint8Array(1280 * 720) }, 4, 20)).toBeNull();
  // Always the same noise.
  let seed = 7;
  const noise = Uint8Array.from({ length: 1280 * 720 }, () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 8388608;
  });
  expect(findNeck({ ...size, data: noise }, 4, 20)).toBeNull();
});

test("one wrong picture does not move the neck", () => {
  const steady = createSteadyNeck();
  const other = moved(({ x, y }) => ({ x: x - 0.1, y }));
  expect(steady(marks)).toBeNull();
  expect(steady(marks)).toBe(marks);
  expect(steady(other)).toBeNull();
  expect(steady(marks)).toBe(marks);
  expect(steady(null)).toBeNull();
  expect(steady(marks)).toBe(marks);
  expect(steady(other)).toBeNull();
  expect(steady(other)).toBe(other);
});
