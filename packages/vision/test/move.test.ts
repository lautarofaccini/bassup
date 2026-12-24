import { describe, expect, it } from "vitest";
import { type HandsFrame, isTapped, seeMove, seeStretch } from "../src/index.ts";

/** A hand with one finger per fret. */
const hand = (fret: number, string = 3) =>
  [0, 1, 2, 3].map((i) => ({ fret: fret + i - 0.4, string }));
/** Thirty pictures per second, with the change at 1 s. */
const film = (at: (seconds: number) => HandsFrame["hands"]): HandsFrame[] =>
  Array.from({ length: 60 }, (_, i) => ({ at: i / 30, hands: at(i / 30) }));
const place = (fret: number, string = 3) => [{ string, fret }];

describe("the move from a note to the next", () => {
  it("is a slide when the same finger goes there", () => {
    const frames = film((at) => [hand(at < 1 ? 5 : 7)]);
    expect(seeMove(frames, 1, place(5), place(7))).toEqual({ how: "slide", finger: 1 });
  });

  it("is another finger when the first one stays", () => {
    const frames = film(() => [hand(5)]);
    expect(seeMove(frames, 1, place(5), place(7))).toEqual({ how: "finger", finger: 1 });
    expect(seeMove(frames, 1, place(7), place(5))).toEqual({ how: "finger", finger: 3 });
  });

  it("is a tap when the other hand reaches the note", () => {
    const frames = film((at) => (at < 0.95 ? [hand(5)] : [hand(12), hand(5)]));
    expect(seeMove(frames, 1, place(5), place(12))?.how).toBe("tap");
    expect(isTapped(frames, 1, place(12))).toBe(true);
    expect(isTapped(frames, 1, place(5))).toBe(false);
  });

  it("is unknown without a hand, or half of the way", () => {
    expect(
      seeMove(
        film(() => []),
        1,
        place(5),
        place(7),
      ),
    ).toBeNull();
    expect(
      seeMove(
        film((at) => (at < 1 ? [hand(5)] : [])),
        1,
        place(5),
        place(7),
      ),
    ).toBeNull();
    const half = film((at) => [hand(at < 1 ? 5 : 6)]);
    expect(seeMove(half, 1, place(5), place(7))).toBeNull();
  });
});

describe("a stretched string", () => {
  it("tells how far the finger went across", () => {
    const frames = film((at) => [hand(7, at > 1 && at < 1.6 ? 2.4 : 3)]);
    expect(seeStretch(frames, 1, place(7))).toBeCloseTo(0.6);
    expect(
      seeStretch(
        film(() => [hand(7)]),
        1,
        place(7),
      ),
    ).toBe(0);
    expect(seeStretch([], 1, place(7))).toBeNull();
  });
});
