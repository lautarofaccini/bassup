import { describe, expect, it } from "vitest";
import { type HandsFrame, isTapped, seeMove, seeNote, seeStretch, wentTo } from "../src/index.ts";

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

describe("the same note on another string", () => {
  const [low, high] = [
    { string: 0, fret: 8 },
    { string: 1, fret: 3 },
  ];
  const both = (to: ReturnType<typeof hand>) => film((at) => [at < 1 ? hand(8, 0) : to]);

  it("is only right when the hand goes there", () => {
    expect(wentTo(both(hand(3, 1)), 0.2, 1.2, low, high)).toBe(true);
    expect(wentTo(both(hand(8, 0)), 0.2, 1.2, low, high)).toBe(false);
  });

  it("follows the hand, even if the string is not clear", () => {
    expect(wentTo(both(hand(3, 0.2)), 0.2, 1.2, low, high)).toBe(true);
    expect(wentTo(both(hand(8, 0.9)), 0.2, 1.2, low, high)).toBe(false);
  });

  it("needs a finger for one, and none for an open string", () => {
    const open = { string: 1, fret: 0 };
    const pressed = { string: 0, fret: 5 };
    expect(wentTo([], 0.2, 1.2, pressed, open)).toBeNull();
    expect(
      wentTo(
        film(() => [hand(5, 0)]),
        0.2,
        1.2,
        pressed,
        open,
      ),
    ).toBe(false);
  });

  it("is unknown without a hand", () => {
    expect(
      wentTo(
        film(() => []),
        0.2,
        1.2,
        low,
        high,
      ),
    ).toBeNull();
  });
});

describe("what was seen of a note", () => {
  it("is the place under a finger", () => {
    const frames = film(() => [hand(5, 1)]);
    const places = [
      { string: 1, fret: 5 },
      { string: 0, fret: 10 },
    ];
    expect(seeNote(frames, 1, places).place).toMatchObject({ string: 1, fret: 5 });
  });

  it("is at least where the hand was, also with one picture per second", () => {
    const frames = [0.4, 1.4].map((at) => ({ at, hands: [hand(5)] }));
    const { place: pressed, hand: near } = seeNote(frames, 1, place(12));
    expect(pressed).toBeNull();
    expect(near).toBeCloseTo(6.1);
    expect(seeNote(frames, 3, place(12)).hand).toBeNull();
  });
});
