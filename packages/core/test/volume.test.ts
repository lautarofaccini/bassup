import { expect, test } from "vitest";
import { judgeVolume } from "../src/index.ts";

const notes = (midi: number, ...levels: number[]) => levels.map((level) => ({ midi, level }));

test("tells the notes that sound much softer or louder than the rest", () => {
  expect(judgeVolume(notes(28, 0.2, 0.22, 0.18, 0.19))).toEqual({ soft: 0, loud: 0 });
  expect(judgeVolume(notes(28, 0.2, 0.08, 0.18, 0.5, 0.21))).toEqual({ soft: 1, loud: 1 });
});

test("compares each note only with itself, and needs a few of them", () => {
  const strings = [...notes(28, 0.1, 0.1, 0.1, 0.1), ...notes(43, 0.4, 0.4, 0.4, 0.4)];
  expect(judgeVolume(strings)).toEqual({ soft: 0, loud: 0 });
  expect(judgeVolume(notes(28, 0.1, 0.5, 0.1))).toBeNull();
});
