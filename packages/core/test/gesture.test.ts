import { expect, test } from "vitest";
import { createGestures, type Gesture, parseNote, type Tuning } from "../src/index.ts";

const tuning: Tuning = {
  a4Hz: 440,
  strings: ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name)),
};
const play = (...notes: [midi: number, at: number][]): Gesture[] => {
  const gestures = createGestures(tuning);
  return notes.flatMap(([midi, at]) => gestures(midi, at) ?? []);
};

test("three quick plucks of the outer strings are orders", () => {
  expect(play([28, 1], [28, 1.2], [28, 1.5])).toEqual(["pause"]);
  expect(play([43, 1], [43, 1.2], [43, 1.4])).toEqual(["skip"]);
  expect(play([33, 1], [33, 1.2], [33, 1.4])).toEqual([]);
});

test("a fourth pluck does not repeat the order", () => {
  expect(play([28, 1], [28, 1.2], [28, 1.4], [28, 1.6])).toEqual(["pause"]);
});

test("slow plucks, echoes and other notes are not", () => {
  expect(play([28, 1], [28, 1.5], [28, 2])).toEqual([]);
  expect(play([28, 1], [28, 1.03], [28, 1.06])).toEqual([]);
  expect(play([28, 1], [28, 1.2], [33, 1.4], [28, 1.6])).toEqual([]);
});
