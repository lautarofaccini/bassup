import { expect, test } from "vitest";
import {
  createGestures,
  GESTURE_PLUCKS,
  type Gesture,
  parseNote,
  type Tuning,
} from "../src/index.ts";

const tuning: Tuning = {
  a4Hz: 440,
  strings: ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name)),
};
const play = (...notes: [midi: number, at: number][]): Gesture[] => {
  const gestures = createGestures(tuning);
  return notes.flatMap(([midi, at]) => {
    const step = gestures(midi, at);
    return step?.count === GESTURE_PLUCKS ? [step.gesture] : [];
  });
};

test("three quick plucks of the outer strings are orders", () => {
  expect(play([28, 1], [28, 1.2], [28, 1.5])).toEqual(["pause"]);
  expect(play([43, 1], [43, 1.2], [43, 1.4])).toEqual(["skip"]);
  expect(play([33, 1], [33, 1.2], [33, 1.4])).toEqual([]);
});

test("the low string takes its time, as in a recording", () => {
  expect(play([28, 13.91], [28, 14.23], [28, 14.7])).toEqual(["pause"]);
  expect(play([28, 11.06], [28, 11.79], [28, 12.14], [28, 12.52])).toEqual(["pause"]);
});

test("tells how much of the order was heard", () => {
  const gestures = createGestures(tuning);
  expect([1, 1.3, 1.6].map((at) => gestures(43, at)?.count)).toEqual([1, 2, 3]);
  expect(gestures(36, 2)).toBeNull();
});

test("a fourth pluck does not repeat the order", () => {
  expect(play([28, 1], [28, 1.2], [28, 1.4], [28, 1.6])).toEqual(["pause"]);
});

test("slow plucks, echoes and other notes are not", () => {
  expect(play([28, 1], [28, 1.7], [28, 2.4])).toEqual([]);
  expect(play([28, 1], [28, 1.03], [28, 1.06])).toEqual([]);
  expect(play([28, 1], [28, 1.2], [33, 1.4], [28, 1.6])).toEqual([]);
});
