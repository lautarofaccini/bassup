import { expect, test } from "vitest";
import { doubtfulParts, inPieces, type MaybeNote, settleNotes } from "../src/index.ts";

const sure = (at: number, ...all: [number, number][]): MaybeNote => ({ at, sure: new Map(all) });
const ALL = [[0, 10]] as const;
/** Asked: an E each second, up to the fourth one. */
const isAsked = (attack: number, midi: number) =>
  midi % 12 === 4 && attack < 4.2 && Math.abs(attack - Math.round(attack)) < 0.2;

test("what is close is heard again together, and no more than so many seconds", () => {
  expect(doubtfulParts([3, 4], [0, 20], 30)).toEqual([[1.5, 5.5]]);
  expect(doubtfulParts([12, 1], [0, 20], 30)).toEqual([
    [0, 2.5],
    [10.5, 13.5],
  ]);
  expect(doubtfulParts([1, 12], [0, 20], 4.5)).toEqual([
    [0, 2.5],
    [10.5, 12.5],
  ]);
  expect(doubtfulParts([], [0, 20], 30)).toEqual([]);
});

test("a long part is cut, and a short one stays", () => {
  expect(
    inPieces(
      [
        [0, 5],
        [7, 9],
      ],
      3,
    ),
  ).toEqual([
    [0, 2.5],
    [2.5, 5],
    [7, 9],
  ]);
});

test("a note that was asked for is found where the live detector heard nothing", () => {
  const live = [{ attack: 1, midi: 28 }];
  const maybe = [sure(1.03, [28, 0.9]), sure(2.03, [28, 0.4]), sure(3.03, [28, 0.1])];
  const settled = settleNotes(live, maybe, ALL, isAsked);
  expect(settled.map(({ midi }) => midi)).toEqual([28, 28]);
  // On the clock of the live detector.
  expect(settled[1]?.attack).toBeCloseTo(2);
});

test("another note is never taken for the one that was asked", () => {
  const settled = settleNotes([], [sure(2, [28, 0.3], [30, 0.95])], ALL, isAsked);
  expect(settled).toEqual([{ attack: 2, midi: 30 }]);
});

test("a note nobody asked for has to be confirmed, but only where it was heard again", () => {
  const live = [
    { attack: 2.5, midi: 33 },
    { attack: 3.5, midi: 35 },
    { attack: 12, midi: 35 },
  ];
  const settled = settleNotes(live, [sure(2.5, [33, 0.1]), sure(3.5, [35, 0.6])], ALL, isAsked);
  expect(settled).toEqual([
    { attack: 3.5, midi: 35 },
    { attack: 12, midi: 35 },
  ]);
});
