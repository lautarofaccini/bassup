import {
  type Instrument,
  midiAt,
  type Position,
  parseNote,
  positionsOf,
  type Tuning,
} from "@bassup/core";
import { describe, expect, test } from "vitest";
import {
  createNeckView,
  type NeckMarks,
  type NeckView,
  type Point,
  type Tips,
  touchOf,
} from "../src/index.ts";

/** A neck seen in perspective: the nut is far and fret 12 is near. */
const marks: NeckMarks = {
  nutLow: { x: 0.9, y: 0.42 },
  nutHigh: { x: 0.9, y: 0.36 },
  twelveLow: { x: 0.45, y: 0.62 },
  twelveHigh: { x: 0.44, y: 0.52 },
};
const instrument: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const tuning = (...notes: string[]): Tuning => ({
  strings: notes.map((note) => {
    const parsed = parseNote(note);
    if (!parsed) throw new Error(note);
    return parsed;
  }),
  a4Hz: 440,
});
const view = (from = marks, strings = 4) => {
  const made = createNeckView(from, strings);
  if (!made) throw new Error("Not a neck");
  return made;
};
const findTouch = (neck: NeckView, frames: readonly Tips[], places: readonly Position[]) =>
  touchOf(
    frames.map((tips) => tips.map(neck.spotOf)),
    places,
  );
const away: Point = { x: 0.1, y: 0.9 };

test("the marks are the corners, and every place goes to the picture and back", () => {
  const neck = view();
  expect(neck.spotOf(marks.twelveHigh).fret).toBeCloseTo(12);
  expect(neck.spotOf(marks.twelveHigh).string).toBeCloseTo(3);
  expect(neck.spotOf(marks.nutLow).fret).toBeCloseTo(0);
  for (const fret of [0, 1, 4.6, 9, 12, 17]) {
    for (const string of [0, 1.5, 3]) {
      const back = neck.spotOf(neck.pointOf({ fret, string }));
      expect(back.fret).toBeCloseTo(fret);
      expect(back.string).toBeCloseTo(string);
    }
  }
});

test("a mirrored or left-handed neck works the same", () => {
  const flip = ({ x, y }: Point) => ({ x: 1 - x, y });
  const { nutLow, nutHigh, twelveLow, twelveHigh } = marks;
  const mirrored = view({
    nutLow: flip(nutLow),
    nutHigh: flip(nutHigh),
    twelveLow: flip(twelveLow),
    twelveHigh: flip(twelveHigh),
  });
  const point = view().pointOf({ fret: 7, string: 2 });
  expect(mirrored.spotOf(flip(point)).fret).toBeCloseTo(7);
});

test("marks out of order or in a line are not a neck", () => {
  const { nutLow, nutHigh, twelveLow, twelveHigh } = marks;
  expect(
    createNeckView({ nutLow, nutHigh, twelveLow: twelveHigh, twelveHigh: twelveLow }, 4),
  ).toBeNull();
  expect(
    createNeckView({ nutLow, nutHigh: nutLow, twelveLow, twelveHigh: twelveLow }, 4),
  ).toBeNull();
});

describe.each([
  ["E standard", ["E1", "A1", "D2", "G2"]],
  ["C drop", ["Bb0", "F1", "Bb1", "Eb2"]],
  ["five strings", ["B0", "E1", "A1", "D2", "G2"]],
])("%s", (_, notes) => {
  const strings = tuning(...notes);
  test("finds the string, the fret and the finger in the whole neck", () => {
    const neck = view(marks, notes.length);
    for (let string = 0; string < notes.length; string++) {
      for (let fret = 1; fret <= 12; fret++) {
        const finger = 1 + ((fret - 1) % 4);
        // One finger for each fret, a little off the string.
        const tips = [1, 2, 3, 4].map((each) =>
          neck.pointOf({ fret: fret - 0.5 + (each - finger), string: string + 0.3 }),
        );
        const midi = midiAt(instrument, strings, { string, fret }) as number;
        const places = positionsOf(instrument, strings, midi);
        const wrong = [away, away, away, away];
        const found = findTouch(neck, [tips, wrong, tips], places);
        expect(found).toMatchObject({ string, fret, finger, isSure: true });
      }
    }
  });
});

test("without a finger near, it is the open string or it does not know", () => {
  const places = [
    { string: 0, fret: 5 },
    { string: 1, fret: 0 },
  ];
  const far = [away, away, away, away];
  expect(findTouch(view(), [far], places)).toMatchObject({ string: 1, fret: 0, finger: null });
  expect(findTouch(view(), [far], places.slice(0, 1))).toBeNull();
  expect(findTouch(view(), [], places)).toBeNull();
});

test("a straight finger near may only rest on the strings", () => {
  const spots = (bend: number) => [[{ fret: 4.6, string: 0, bend }]];
  const pressed = { string: 0, fret: 5 };
  const open = { string: 1, fret: 0 };
  expect(touchOf(spots(145), [pressed, open])).toBeNull();
  expect(touchOf(spots(115), [pressed, open])).toMatchObject(pressed);
  // When the note cannot be open, a finger has to press it.
  expect(touchOf(spots(145), [pressed])).toMatchObject(pressed);
});

test("two fingers on the same place leave a doubt", () => {
  const at = (fret: number) => view().pointOf({ fret, string: 1 });
  const places = [{ string: 1, fret: 5 }];
  const tips = [at(3), at(4.6), at(4.65), at(8)];
  expect(findTouch(view(), [tips], places)).toMatchObject({ finger: 2, isSure: false });
});
