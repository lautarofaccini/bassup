import { expect, test } from "vitest";
import {
  type FingerOptions,
  fingerBars,
  fingerKeys,
  fingerSong,
  type HandNote,
  type PlacedNote,
} from "../src/index.ts";

const COMFORTABLE: FingerOptions = { rakes: true };
/** Quick notes, written as string and fret: "0/5". */
const play = (text: string, start = 0, spacing = 0.15): HandNote[] =>
  text.split(" ").flatMap((each, i) => {
    if (each === "-") return [];
    const [string = 0, fret = 0] = each.split("/").map(Number);
    return [{ at: start + i * spacing, string, fret }];
  });
const right = (notes: HandNote[], loops = false, options = COMFORTABLE) =>
  fingerBars([notes], loops, options)
    .flat()
    .map((each) => each.right)
    .join("");
const left = (notes: HandNote[]) =>
  fingerBars([notes], false, COMFORTABLE)
    .flat()
    .map((each) => each.left)
    .join("");

test("on the same string the fingers alternate", () => {
  expect(right(play("0/5 0/5 0/5 0/5 0/5"))).toBe("12121");
});

test("down a string the same finger goes on, and up a string it is the other one", () => {
  expect(right(play("3/5 2/5 1/5 0/5"))).toBe("1111");
  expect(right(play("0/5 1/5 2/5 3/5"))).toBe("1212");
  expect(right(play("3/5 2/5 1/5 0/5"), false, { rakes: false })).toMatch(/^(1212|2121)$/);
});

test("a riff always starts with the same finger, and repeats one where there is time", () => {
  const riff = play("0/0 0/0 0/0 - - 0/0 0/3");
  const bars = [0, 1, 2, 3].map((bar) =>
    riff.map((note) => ({ ...note, at: note.at + bar * 8 * 0.15 })),
  );
  const all = fingerBars(bars, true, COMFORTABLE).map((bar) => bar.map((each) => each.right));
  for (const bar of all) expect(bar).toEqual(all[0]);
  expect(all[0]?.at(-1)).not.toBe(all[0]?.[0]);
  expect(all[0]?.slice(0, 3)).toEqual([1, 2, 1]);
});

test("two bars that take turns are solved together", () => {
  const texts = ["1/5 0/5 0/5", "0/3 0/3 0/3 1/5"];
  const bars = Array.from({ length: 6 }, (_, i) =>
    play(texts[i % 2] ?? "", Math.floor(i / 2) * 1.05 + (i % 2) * 0.45),
  );
  const all = fingerBars(bars, true, COMFORTABLE).map((bar) =>
    bar.map((each) => each.right).join(""),
  );
  expect(new Set(all)).toEqual(new Set(["112", "1212"]));
});

test("only what is plucked needs the right hand", () => {
  const [first, second, third] = play("2/5 2/7 2/5");
  if (!first || !second || !third) throw new Error("missing");
  const notes = [first, { ...second, how: "hammer" as const }, { ...third, how: "pull" as const }];
  expect(fingerBars([notes], false, COMFORTABLE)[0]?.map((each) => each.right)).toEqual([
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
  expect(keys[1]).toBe(keys[5]);
  expect(new Set(keys).size).toBe(4);
});
