import { expect, test } from "vitest";
import {
  bestTry,
  createCourse,
  exerciseSteps,
  type Instrument,
  judgeWhole,
  parseNote,
  seriesOf,
  silenceAfter,
} from "../src/index.ts";

const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const strings = ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name));
const all = exerciseSteps(
  { kind: "chromatic" },
  bass,
  { a4Hz: 440, strings },
  {
    maxFret: 4,
    accidentals: true,
  },
);

const steps = seriesOf(all)[0] ?? [];
const play = (midis: readonly number[], every = 0.3) =>
  midis.map((midi, i) => ({ attack: 1 + i * every, midi }));
const WHOLE = [28, 29, 30, 31, 32, 31, 30, 29, 28];

test("a whole series played well", () => {
  const { right, extra, reached } = judgeWhole(steps, play(WHOLE));
  expect(right).toEqual(WHOLE.map(() => true));
  expect([extra, reached]).toEqual([0, 9]);
});

test("a wrong note, a missed one or one more leave the rest where it was", () => {
  const wrong = judgeWhole(steps, play([28, 29, 33, 31, 32, 31, 30, 29, 28]));
  expect(wrong.right).toEqual([true, true, false, true, true, true, true, true, true]);
  expect(wrong.heard[2]).toBe(2);

  const missed = judgeWhole(steps, play([28, 29, 31, 32, 31, 30, 29, 28]));
  expect(missed.right.filter(Boolean)).toHaveLength(8);
  expect(missed.heard[2]).toBeNull();

  const more = judgeWhole(steps, play([28, 29, 30, 30, 31, 32, 31, 30, 29, 28]));
  expect(more.right.every(Boolean)).toBe(true);
  expect(more.extra).toBe(1);
  // The same string, heard again at once, is not another note.
  const rings = judgeWhole(steps, play([28, 29, 30, 30, 31, 32, 31, 30, 29, 28], 0.1));
  expect(rings.extra).toBe(0);
});

test("who starts again, or plays on, is judged by the best time", () => {
  const tryOf = (midis: number[]) => bestTry(steps, play(midis));
  expect(tryOf(WHOLE)).toEqual([0, 9]);
  // Twice in a row: the first one was right.
  expect(tryOf([...WHOLE, ...WHOLE])).toEqual([0, 9]);
  // A false start.
  expect(tryOf([28, 29, 34, ...WHOLE])).toEqual([3, 12]);
  // Playing something else after the end.
  expect(tryOf([...WHOLE, 40, 45])).toEqual([0, 9]);
  // A wrong note at the beginning is still told.
  const [from] = tryOf([33, 29, 30, 31, 32, 31, 30, 29, 28]);
  expect(from).toBe(0);
  expect(bestTry(steps, [])).toEqual([0, 0]);
});

test("it knows how far the player is, also after a mistake", () => {
  expect(judgeWhole(steps, []).reached).toBe(0);
  expect(judgeWhole(steps, play([28, 29, 30])).reached).toBe(3);
  expect(judgeWhole(steps, play([28, 29, 34, 31])).reached).toBe(4);
  expect(judgeWhole(steps, play([28, 29, 31, 32])).reached).toBe(5);
});

test("a lesson tells what comes next, only up to the end of the part", () => {
  const course = createCourse(all, {
    passed: false,
    isKnown: () => false,
    last: null,
    isEar: false,
    help: "auto",
  });
  const names = () => course.ahead().map(({ midi }) => midi);
  const first = course.next();
  const part = names();
  expect(first?.midi).toBe(28);
  expect(part.length).toBeGreaterThan(1);
  for (const midi of part) expect(course.next()?.midi).toBe(midi);
  expect(names()).toEqual([]);
  // Without an order there is nothing to look at.
  const none = { passed: false, isKnown: () => false, last: null, isEar: false } as const;
  expect(createCourse([], { ...none, help: "auto" }).ahead()).toEqual([]);
});

test("a pause is longer for who plays slowly", () => {
  expect(silenceAfter([1])).toBe(6);
  expect(silenceAfter([1, 1.2, 1.4, 1.6])).toBe(3);
  expect(silenceAfter([1, 2, 3, 4])).toBe(4);
  expect(silenceAfter([1, 4, 7])).toBe(6);
});
