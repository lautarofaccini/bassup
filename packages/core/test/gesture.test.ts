import { expect, test } from "vitest";
import { createGesture, GESTURE_PLUCKS, parseNote, type Tuning } from "../src/index.ts";

const tuning: Tuning = {
  a4Hz: 440,
  strings: ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name)),
};
/** How many orders there are. */
const play = (...notes: [midi: number, at: number][]): number => {
  const gesture = createGesture(tuning);
  return notes.filter(([midi, at]) => gesture(midi, at) === GESTURE_PLUCKS).length;
};

test("three quick plucks of the highest string are an order", () => {
  expect(play([43, 1], [43, 1.2], [43, 1.4])).toBe(1);
  expect(play([43, 11.06], [43, 11.79], [43, 12.14], [43, 12.52])).toBe(1);
  expect(play([28, 1], [28, 1.2], [28, 1.5])).toBe(0);
});

test("tells how much of the order was heard", () => {
  const gesture = createGesture(tuning);
  expect([1, 1.3, 1.6].map((at) => gesture(43, at))).toEqual([1, 2, 3]);
  expect(gesture(36, 2)).toBe(0);
});

test("a fourth pluck does not repeat the order", () => {
  expect(play([43, 1], [43, 1.2], [43, 1.4], [43, 1.6])).toBe(1);
});

test("slow plucks, echoes and other notes are not", () => {
  expect(play([43, 1], [43, 1.7], [43, 2.4])).toBe(0);
  expect(play([43, 1], [43, 1.03], [43, 1.06])).toBe(0);
  expect(play([43, 1], [43, 1.2], [33, 1.4], [43, 1.6])).toBe(0);
});
