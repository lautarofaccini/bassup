import { expect, test } from "vitest";
import {
  barsOf,
  changeNote,
  findDelay,
  parseNote,
  placeNotes,
  placesOf,
  readTake,
  type Tuning,
  tabText,
  toTab,
  voicing,
} from "../src/index.ts";

const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
const tuned = (...names: string[]): Tuning => ({
  strings: names.map((name) => {
    const note = parseNote(name);
    if (!note) throw new Error(name);
    return note;
  }),
  a4Hz: 440,
});
const standard = tuned("E1", "A1", "D2", "G2");

/** The sound of a string that stops at some moment. */
const curve = (end: number) =>
  Array.from({ length: 400 }, (_, i) => ({
    at: i / 100,
    midi: 40,
    level: i / 100 < end ? 0.1 : 0,
  }));

test("a note lasts until the string is muted or the next one starts", () => {
  const pluck = (at: number) => ({ at, midi: 40, level: 0.1 });
  const notes = readTake([pluck(0.5), pluck(1)], curve(2), [], 0.01);
  expect(notes.map(({ end }) => end)).toEqual([1, expect.closeTo(2, 1)]);
});

test("keeps the muted hits and leaves out the noise of the fingers", () => {
  const plucks = [
    { at: 0.5, midi: 40, level: 0.1 },
    { at: 0.8, midi: null, level: 0.08 },
    { at: 1.1, midi: null, level: 0.02 },
  ];
  expect(readTake(plucks, curve(3), [], 0.01).map(({ midi }) => midi)).toEqual([40, null]);
});

test("a technique changes its own note, or adds the one without a pluck", () => {
  const plucks = [
    { at: 0.5, midi: 48, level: 0.1 },
    { at: 1.02, midi: 50, level: 0.05 },
  ];
  const hammer = (at: number) => ({ technique: "hammer" as const, at, from: 48, to: 50 });
  const bend = { technique: "bend" as const, at: 0.7, from: 48, to: 49 };
  const heard = readTake(plucks, curve(3), [bend, hammer(1), hammer(1.6)], 0.01);
  expect(heard.map(({ midi, how }) => [midi, how])).toEqual([
    [48, "bend"],
    [50, "hammer"],
    [50, "hammer"],
  ]);
});

test("places a scale in one position, and believes the camera", () => {
  const scale = [36, 38, 40, 41, 43, 45, 47, 48].map((midi) => ({ midi }));
  const places = placeNotes(scale, bass, standard);
  const frets = places.map(({ fret }) => fret ?? 0).filter((fret) => fret > 0);
  expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(4);
  const [seen] = placeNotes([{ midi: 48 }], bass, standard, () => ({ string: 1, fret: 15 }));
  expect(seen).toMatchObject({ string: 1, fret: 15 });
  expect(placeNotes([{ midi: 90 }, { midi: null }], bass, standard)).toMatchObject([
    { fret: null },
  ]);
});

test("places the notes in any tuning", () => {
  const drop = tuned("Bb0", "F1", "Bb1", "Eb2");
  expect(placeNotes([{ midi: 22 }], bass, drop)).toMatchObject([{ string: 0, fret: 0 }]);
});

test("finds the delay of the equipment", () => {
  const times = [0.11, 0.62, 0.86, 1.36, 1.62];
  expect(findDelay(times, 0.125, 0.1)).toBeCloseTo(0.114, 2);
  expect(findDelay([], 0.125, 0.1)).toBe(0.1);
});

test("writes the tablature on the sixteenths", () => {
  const note = (at: number, string: number, fret: number | null, how?: "hammer") => ({
    at: at + 0.1,
    end: at + 0.35,
    midi: 40,
    string,
    fret,
    how,
  });
  const tab = toTab(
    [
      note(-1, 0, 1),
      note(0, 0, 3),
      note(0.51, 0, 5, "hammer"),
      note(1, 1, null),
      note(2.24, 3, 12),
    ],
    120,
    0.1,
  );
  expect(tab.map(({ slot }) => slot)).toEqual([0, 4, 8, 18]);
  expect(tab[0]?.length).toBe(2);
  expect(tabText(tab, ["E", "A", "D", "G"], 1)).toBe(
    [
      "G|------------------------------------------------|",
      "D|------------------------------------------------|",
      "A|------------------------x-----------------------|",
      "E|3-----------h5----------------------------------|",
      "",
      "G|------12----------------------------------------|",
      "D|------------------------------------------------|",
      "A|------------------------------------------------|",
      "E|------------------------------------------------|",
    ].join("\n"),
  );
  expect(barsOf(tab, 1, 2)).toMatchObject([{ slot: 2, string: 3 }]);
});

test("the guitar plays over the bass, and the guide shows only the chosen notes", () => {
  expect(voicing(9, { degree: 0, kind: "m" })).toEqual([57, 60, 64, 69]);
  const roots = placesOf(bass, standard, 9, [0], 12);
  expect(roots).toContainEqual({ string: 0, fret: 5, semitones: 0 });
  expect(roots.every(({ semitones }) => semitones === 0)).toBe(true);
});

test("a note is not moved over another one nor out of the bars", () => {
  const [a, b] = [
    { slot: 0, length: 2, string: 0, fret: 3 },
    { slot: 4, length: 2, string: 0, fret: 5 },
  ];
  const tab = [a, b];
  expect(changeNote(tab, a, { slot: 4 }, 1)).toBe(tab);
  expect(changeNote(tab, a, { slot: -1 }, 1)).toBe(tab);
  expect(changeNote(tab, a, { fret: -1 }, 1)).toBe(tab);
  expect(changeNote(tab, b, { length: 13 }, 1)).toBe(tab);
  expect(changeNote(tab, a, { slot: 8 }, 1)).toEqual([b, { ...a, slot: 8 }]);
});
