import { expect, test } from "vitest";
import {
  type AskedMoment,
  askSong,
  fitSong,
  judgeSong,
  parseNote,
  parseTabText,
  type Song,
  songOfTab,
  songPlace,
  songTime,
  type TabNote,
  type Tuning,
  tabText,
} from "../src/index.ts";

const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
const tuned = (...names: string[]): Tuning => ({
  strings: names.map((name) => parseNote(name) ?? expect.fail(name)),
  a4Hz: 440,
});
const standard = tuned("E1", "A1", "D2", "G2");
const read = (text: string) => parseTabText(text, "Song") ?? expect.fail("No tablature");

test("reads the tablature that the app writes", () => {
  const tab: TabNote[] = [
    { slot: 0, length: 4, string: 0, fret: 3 },
    { slot: 4, length: 4, string: 0, fret: 5, how: "hammer" },
    { slot: 8, length: 10, string: 1, fret: null },
    { slot: 18, length: 14, string: 3, fret: 12 },
  ];
  const text = `Riff · 92 BPM\n\n${tabText(tab, ["E", "A", "D", "G"])}\n`;
  expect(read(text)).toEqual({
    ...songOfTab("Song", tab, { bars: 2, bpm: 92, tuning: standard }),
    notes: songOfTab("Song", tab, { bars: 2, bpm: 92, tuning: standard }).notes,
  });
});

test("reads a tablature from anywhere, with its tuning and its words", () => {
  const song = read(`
[Verse]  tuned down
F |----------------|----------------|
C |----------------|--------5h7-----|
G |------0---------|----------------|
C |-0-------x---3b-|0---------------|
Some words here
`);
  expect(song.strings).toEqual([24, 31, 36, 41]);
  expect(song.bars).toHaveLength(2);
  expect(song.notes.map(({ at, midi, how }) => [at, midi, how])).toEqual([
    [0.25, 24, undefined],
    [1.5, 31, undefined],
    [2.25, null, undefined],
    [3.25, 27, "bend"],
    [4, 24, undefined],
    [6, 41, undefined],
    [6.5, 43, "hammer"],
  ]);
  expect(song.notes[0]?.length).toBe(1.25);
});

test("a text without a tablature is not one", () => {
  expect(parseTabText("Hello\n- one\n- two\n", "Song")).toBeNull();
  expect(parseTabText("E|---\nA|---\n", "Song")).toBeNull();
});

const song = (notes: Song["notes"], strings: number[] = []): Song => ({
  title: "Song",
  strings,
  bars: [
    { at: 0, beats: 4, bpm: 120 },
    { at: 4, beats: 3, bpm: 60 },
  ],
  notes,
});

test("keeps the written places if the strings are the same, also with more of them", () => {
  const written = song(
    [{ at: 0, length: 1, midi: 40, place: { string: 0, fret: 12 } }],
    [28, 33, 38, 43],
  );
  expect(fitSong(written, bass, standard).notes).toMatchObject([{ string: 0, fret: 12 }]);
  const five = tuned("B0", "E1", "A1", "D2", "G2");
  expect(fitSong(written, bass, five).notes).toMatchObject([{ string: 1, fret: 12 }]);
});

test("moves the notes to another tuning, and tells the ones that do not exist", () => {
  const chord = [28, 40].map((midi) => ({ at: 0, length: 1, midi, place: null }));
  const low = { at: 1, length: 1, midi: 20, place: null };
  const fitted = fitSong(song([...chord, low]), bass, tuned("Bb0", "F1", "Bb1", "Eb2"));
  expect(fitted.lost).toBe(1);
  expect(new Set(fitted.notes.map(({ string }) => string)).size).toBe(2);
});

test("each bar has its own tempo", () => {
  const time = songTime(song([]).bars, 0, 0.5);
  expect(time(4)).toBeCloseTo(4);
  expect(time(5)).toBeCloseTo(6);
  expect(songPlace(song([]).bars, 0, 0.5)(6)).toBeCloseTo(5);
  const { moments, seconds } = askSong(
    fitSong(song([{ at: 4, length: 1, midi: 33, place: null }]), bass, standard),
    1,
    2,
    1,
  );
  expect(moments).toEqual([{ at: 0, end: 1, midis: [33] }]);
  expect(seconds).toBeCloseTo(3);
});

const asked: AskedMoment[] = [0, 0.5, 1, 2].map((at, i) => ({
  at,
  end: at + 0.45,
  midis: [33 + i],
}));
const pass = (change: (i: number) => object = () => ({})) =>
  asked.map(({ at }, i) => ({ attack: at + 0.1, midi: 33 + i, end: at + 0.5, ...change(i) }));

test("a good pass is clean, whatever the delay of the equipment", () => {
  expect(judgeSong(asked, pass())).toMatchObject({ right: 4, asked: 4, extra: 0, clean: true });
});

test("tells what went wrong with each note", () => {
  const only = (i: number, change: object) =>
    judgeSong(
      asked,
      pass((each) => (each === i ? change : {})),
    ).marks[i];
  expect(only(1, { midi: 40 })).toBe("wrong");
  expect(only(1, { attack: 0.73 })).toBe("late");
  expect(only(2, { attack: 0.97 })).toBe("early");
  expect(only(2, { end: 1.9 })).toBe("long");
  expect(only(3, { end: 2.2 })).toBe("short");
  expect(judgeSong(asked, pass().slice(1)).marks[0]).toBe("missed");
  const loose = { attack: 1.6, midi: 50, end: 1.7 };
  expect(judgeSong(asked, [...pass(), loose])).toMatchObject({ extra: 1, clean: false });
});

test("a muted hit is not judged, and a chord takes any of its notes", () => {
  const moments = [
    { at: 0, end: 0.4, midis: [33, 40] },
    { at: 1, end: 1.1, midis: [] },
  ];
  const played = [
    { attack: 0, midi: 40, end: 0.4 },
    { attack: 1, midi: 30, end: 1.1 },
  ];
  expect(judgeSong(moments, played)).toMatchObject({ asked: 1, right: 1, extra: 0 });
});

test("six lines are a guitar when their names say so, or when who plays has one", () => {
  const rows = (names: string) => [...names].map((name) => `${name}|--0-------|`).join("\n");
  const guitar = [40, 45, 50, 55, 59, 64];
  expect(parseTabText(rows("eBGDAE"), "Song")?.strings).toEqual(guitar);
  expect(parseTabText(rows("eBGDAD"), "Song")?.strings).toEqual([38, ...guitar.slice(1)]);
  expect(parseTabText(rows("CGDAEB"), "Song", "guitar")?.strings).toEqual([23, 28, 33, 38, 43, 48]);
  const unnamed = rows("||||||");
  expect(parseTabText(unnamed, "Song", "guitar")?.strings).toEqual(guitar);
  expect(parseTabText(unnamed, "Song")?.strings).toEqual([23, 28, 33, 38, 43, 48]);
});
