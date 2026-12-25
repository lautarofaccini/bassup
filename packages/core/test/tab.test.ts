import { expect, test } from "vitest";
import {
  barsOf,
  changeEqual,
  changeNote,
  parseNote,
  placeNotes,
  placesOf,
  quantize,
  readTake,
  type Tuning,
  tabText,
  toTab,
  voicing,
  writeFret,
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
  const [seen] = placeNotes([{ midi: 48 }], bass, standard, () => ({
    place: { string: 1, fret: 15 },
    hand: null,
  }));
  expect(seen).toMatchObject({ string: 1, fret: 15 });
  expect(placeNotes([{ midi: 90 }, { midi: null }], bass, standard)).toMatchObject([
    { fret: null },
  ]);
});

test("places the notes in any tuning", () => {
  const drop = tuned("Bb0", "F1", "Bb1", "Eb2");
  expect(placeNotes([{ midi: 22 }], bass, drop)).toMatchObject([{ string: 0, fret: 0 }]);
});

test("a note that comes back stays on its place, near the hand that the camera saw", () => {
  const line = [28, 28, 40, 28, 38, 28, 28, 40, 28, 40, 28, 37, 28, 40].map((midi) => ({ midi }));
  const strings = placeNotes(line, bass, standard).filter(({ midi }) => midi === 40);
  expect(new Set(strings.map(({ string }) => string)).size).toBe(1);
  const near = (hand: number) =>
    placeNotes([{ midi: 45 }], bass, standard, () => ({ place: null, hand }))[0]?.fret;
  expect([near(2), near(12), near(17)]).toEqual([2, 12, 17]);
});

test("follows a player who drifts away from the metronome", () => {
  const slot = 0.125;
  const written = [0, 2, 4, 6, 8, 10, 12, 14, 16, 20, 22, 24, 25, 26, 28, 30, 32];
  const times = written.map((at, i) => at * slot + 0.1 + 0.006 * i);
  expect(quantize(times, slot, 0.08).slots).toEqual(written);
  const steady = quantize(
    written.map((at) => at * slot + 0.11),
    slot,
    0.1,
  );
  expect(steady.slots).toEqual(written);
  expect(steady.delay).toBeCloseTo(0.11, 3);
  expect(quantize([], slot, 0.1)).toEqual({ slots: [], delay: 0.1 });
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
    [-8, 0, 4, 8, 18],
    120,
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

test("writes a fret where the cursor is, and corrects all the equal ones", () => {
  const note = (slot: number, string: number, fret: number) => ({ slot, length: 2, string, fret });
  const tab = [note(0, 0, 12), note(4, 0, 12), note(6, 0, 0)];
  expect(writeFret(tab, { slot: 4, string: 0 }, 7, 1)[1]).toEqual(note(4, 0, 7));
  expect(writeFret(tab, { slot: 5, string: 0 }, 3, 1)).toContainEqual({
    ...note(5, 0, 3),
    length: 1,
  });
  expect(writeFret(tab, { slot: 15, string: 2 }, null, 1)).toHaveLength(4);
  const moved = changeEqual(tab, { string: 0, fret: 12 }, { string: 1, fret: 7 });
  expect(moved).toEqual([note(0, 1, 7), note(4, 1, 7), note(6, 0, 0)]);
});
