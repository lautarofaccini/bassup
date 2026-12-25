import { expect, test } from "vitest";
import {
  fingerBars,
  fingerKeys,
  fingerSong,
  type HandNote,
  isOtherFinger,
  type Lap,
  learnFromSong,
  type PlacedNote,
  type PluckOptions,
} from "../src/index.ts";

const COMFORTABLE: PluckOptions = { rakes: true };
/** Quick notes, written as string and fret: "0/5". */
const SPACING = 0.15;
const play = (text: string, start = 0): HandNote[] =>
  text.split(" ").flatMap((each, i) => {
    if (each === "-") return [];
    const [string = 0, fret = 0] = each.split("/").map(Number);
    const inBar = i / 4;
    const at = start + i * SPACING;
    return [{ at, beat: at / SPACING / 4, inBar, string, fret }];
  });
const right = (notes: HandNote[], lap: Lap | null = null, options = COMFORTABLE) =>
  fingerBars([notes], lap, options)
    .flat()
    .map((each) => each.right)
    .join("");
const left = (notes: HandNote[]) =>
  fingerBars([notes], null, COMFORTABLE)
    .flat()
    .map((each) => each.left)
    .join("");

test("on the same string the fingers alternate", () => {
  expect(right(play("0/5 0/5 0/5 0/5 0/5"))).toBe("12121");
});

test("down a string the same finger goes on, and up a string it is the other one", () => {
  expect(right(play("3/5 2/5 1/5 0/5"))).toBe("1111");
  expect(right(play("0/5 1/5 2/5 3/5"))).toBe("1212");
  expect(right(play("3/5 2/5 1/5 0/5"), null, { rakes: false })).toMatch(/^(1212|2121)$/);
});

test("only what is plucked needs the right hand", () => {
  const [first, second, third] = play("2/5 2/7 2/5");
  if (!first || !second || !third) throw new Error("missing");
  const notes = [first, { ...second, how: "hammer" as const }, { ...third, how: "pull" as const }];
  expect(fingerBars([notes], null, COMFORTABLE)[0]?.map((each) => each.right)).toEqual([
    1,
    null,
    null,
  ]);
  expect(left(notes)).toBe("131");
});

test("the left hand uses one finger per fret", () => {
  // A major scale from its root.
  expect(left(play("0/8 0/10 1/7 1/8 1/10 2/7 2/9 2/10"))).toBe("24124134");
  expect(left(play("0/0 0/1 0/2 0/3 0/4"))).toBe("01234");
  expect(left(play("0/8 2/10 0/8 2/10"))).toBe("1313");
});

test("a finger that the player chose is kept in a song, and the rest follows it", () => {
  const notes: PlacedNote[] = [0, 1, 2, 3].map((i) => ({
    at: i / 2,
    length: 0.5,
    midi: 33,
    string: 0,
    fret: 5,
    place: null,
  }));
  const song = { bars: [{ at: 0, beats: 4, bpm: 160 }], notes };
  const fingers = (chosen = new Map()) =>
    [...fingerSong(song, COMFORTABLE, chosen).values()].map((each) => each.right).join("");
  expect(fingers()).toBe("1212");
  expect(fingers(new Map([[notes[1], { right: 1 }]]))).toBe("2121");
  const [first] = fingerSong(
    song,
    COMFORTABLE,
    new Map([[notes[0] as PlacedNote, { left: 4 }]]),
  ).values();
  expect(first?.left).toBe(4);
});

test("equal bars are played alike, and share what the player chose", () => {
  const notes: PlacedNote[] = [8, 10, 3, 5, 8, 10].map((fret, i) => ({
    at: i * 2,
    length: 1,
    midi: 28 + fret,
    string: 0,
    fret,
    place: null,
  }));
  const bars = [0, 4, 8].map((at) => ({ at, beats: 4, bpm: 200 }));
  const all = [...fingerSong({ bars, notes }, COMFORTABLE).values()].map((each) => each.left);
  expect(all.slice(0, 2)).toEqual(all.slice(4));
  const keys = [...fingerKeys({ bars, notes }).values()];
  expect(keys[1]?.alike).toBe(keys[5]?.alike);
  expect(new Set(keys.map(({ alike }) => alike)).size).toBe(4);
  expect(new Set(keys.map(({ here }) => here)).size).toBe(6);
});

test("a finger next to the one asked may be a mistake of the camera", () => {
  expect(isOtherFinger(4, 1)).toBe(true);
  expect(isOtherFinger(2, 1)).toBe(false);
  // An open string has no finger.
  expect(isOtherFinger(3, 0)).toBe(false);
});

test("a correction in a song changes how the rest of it is played", () => {
  const notes: PlacedNote[] = [0, 1, 1.5, 2, 3, 3.5].map((at) => ({
    at,
    length: 0.5,
    midi: 33,
    string: 0,
    fret: 5,
    place: null,
  }));
  const song = { bars: [{ at: 0, beats: 4, bpm: 120 }], notes };
  const second = notes[1] as PlacedNote;
  const before = fingerSong(song, COMFORTABLE).get(second)?.right;
  expect(before).toBe(1);
  let habits = {};
  for (let i = 0; i < 4; i++) {
    habits = learnFromSong(song, { ...COMFORTABLE, habits }, new Map(), second, 2);
  }
  expect(fingerSong(song, { ...COMFORTABLE, habits }).get(second)?.right).toBe(2);
});
