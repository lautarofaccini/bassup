import { expect, test } from "vitest";
import { DOWN, type PlacedNote, pickSong, strokeAt, UP } from "../src/index.ts";

const strokes = (moments: readonly number[], how?: PlacedNote["how"]) => {
  const notes = moments.map(
    (at): PlacedNote => ({ at, length: 0.25, midi: 45, place: null, string: 1, fret: 0, how }),
  );
  const found = pickSong({ bars: [{ at: 0, beats: 4, bpm: 100 }], notes });
  return notes.map((note) => found.get(note));
};

test("goes down on the beat and up between two, also after a rest", () => {
  expect(strokes([0, 1, 2, 3])).toEqual([DOWN, DOWN, DOWN, DOWN]);
  expect(strokes([0, 0.5, 1.5, 2])).toEqual([DOWN, UP, UP, DOWN]);
  expect(strokes([0, 0.25, 0.5, 0.75, 1])).toEqual([DOWN, UP, DOWN, UP, DOWN]);
});

test("alternates in triplets", () => {
  expect(strokes([0, 1 / 3, 2 / 3, 1, 4 / 3, 5 / 3])).toEqual([DOWN, UP, DOWN, UP, DOWN, UP]);
});

test("the notes of the left hand have no stroke", () => {
  expect(strokes([0, 0.5], "hammer")).toEqual([undefined, undefined]);
});

test("without anything between the beats every stroke goes down", () => {
  expect([0, 1, 2].map((place) => strokeAt(place, 1))).toEqual([DOWN, DOWN, DOWN]);
});
