import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  type ExerciseSpec,
  exerciseSteps,
  gridOf,
  judgeTempo,
  nextTempo,
  paceOf,
  parseNote,
  playedInstead,
  QUICK,
  seriesOf,
  type TempoLevel,
  tempoAfter,
} from "../src/index.ts";

const SPACING = 0.5;
const scale = [36, 38, 40, 41, 43, 45, 47, 48];
const asked = scale.map((midi, i) => ({ at: 10 + i * SPACING, pitchClass: midi % 12 }));
const play = (late: (i: number) => number) =>
  scale.map((midi, i) => ({ midi, attack: 10 + i * SPACING + late(i) }));

test("a steady run is clean, whatever the delay of the equipment", () => {
  fc.assert(
    fc.property(
      fc.double({ min: -0.08, max: 0.35, noNaN: true }),
      fc.array(fc.double({ min: -0.03, max: 0.03, noNaN: true }), { minLength: 8, maxLength: 8 }),
      (delay, jitter) => {
        const result = judgeTempo(
          asked,
          play((i) => delay + (jitter[i] ?? 0)),
          SPACING,
        );
        expect(result).toMatchObject({ right: 8, extra: 0, clean: true });
        expect(Math.abs(result.offset - delay)).toBeLessThan(0.031);
      },
    ),
  );
});

test("the same note over and over is also followed", () => {
  const beats = Array.from({ length: 8 }, (_, i) => ({ at: i, pitchClass: 4 }));
  const played = beats.map(({ at }) => ({ midi: 28, attack: at + 0.15 }));
  expect(judgeTempo(beats, played, 1)).toMatchObject({ right: 8, extra: 0, clean: true });
  expect(judgeTempo(beats, played.slice(1), 1)).toMatchObject({ right: 7, clean: true });
  const ringing = [...played, { midi: 28, attack: 3.5 }];
  expect(judgeTempo(beats, ringing, 1)).toMatchObject({ extra: 0, perfect: true });
});

test("a mistake or two are fine, and more are not", () => {
  const late = judgeTempo(
    asked,
    play((i) => (i === 3 ? 0.25 : 0.1)),
    SPACING,
  );
  expect(late).toMatchObject({ clean: true, perfect: false });
  expect(late.notes[3]?.lateMs).toBeCloseTo(150, -1);
  const steady = play(() => 0.1);
  expect(judgeTempo(asked, steady.toSpliced(3, 1), SPACING)).toMatchObject({
    right: 7,
    clean: true,
    perfect: false,
  });
  const wrong = steady.with(2, { midi: 39, attack: 11.1 });
  expect(judgeTempo(asked, wrong, SPACING)).toMatchObject({ right: 7, extra: 1, clean: true });
  const extra = [...steady, { midi: 50, attack: 11.3 }];
  expect(judgeTempo(asked, extra, SPACING)).toMatchObject({ right: 8, extra: 1, clean: true });
  const three = play((i) => (i % 3 === 0 ? 0.28 : 0.1));
  expect(judgeTempo(asked, three, SPACING).clean).toBe(false);
  expect(judgeTempo(asked, [], SPACING)).toMatchObject({ right: 0, extra: 0, clean: false });
});

test("tells who rushes from who drags", () => {
  expect(
    judgeTempo(
      asked,
      play((i) => -0.015 * i),
      SPACING,
    ).driftMs,
  ).toBeLessThan(-50);
  expect(
    judgeTempo(
      asked,
      play((i) => 0.015 * i),
      SPACING,
    ).driftMs,
  ).toBeGreaterThan(50);
});

test("three clean runs speed it up, and five failed ones in a row slow it down", () => {
  const after = (start: TempoLevel, ...runs: boolean[]) =>
    runs.reduce<TempoLevel>((level, clean) => nextTempo(level, { clean }), start);
  const start = { bpm: 60, streak: 0 };
  expect(after(start, true, true, true)).toEqual({ bpm: 65, streak: 0 });
  expect(after(start, true, true, false, true, true)).toEqual({ bpm: 65, streak: 0 });
  expect(after(start, false, false, false, false)).toEqual({ bpm: 60, streak: -4 });
  expect(after(start, false, false, false, false, false)).toEqual({ bpm: 55, streak: 0 });
  expect(after({ bpm: 20, streak: 0 }, false, false, false, false, false).bpm).toBe(20);
  expect(after({ bpm: 300, streak: 0 }, true, true, true).bpm).toBe(300);
});

test("who already plays goes faster at once, until it is hard", () => {
  const next = (bpm: number, streak: number, clean: boolean, perfect = false) =>
    nextTempo({ bpm, streak }, { clean, perfect }, QUICK);
  expect(next(80, 0, true, true)).toEqual({ bpm: 90, streak: 0 });
  expect(next(120, 0, true, true)).toEqual({ bpm: 140, streak: 0 });
  expect(next(80, 0, true)).toEqual({ bpm: 80, streak: 1 });
  expect(next(80, 1, true).bpm).toBe(90);
  expect(next(80, -2, false)).toEqual({ bpm: 75, streak: 0 });
  expect(tempoAfter(60, [], QUICK)).toEqual({ bpm: 80, streak: 0 });
  // A beginner who plays it right once stays.
  expect(nextTempo({ bpm: 60, streak: 0 }, { clean: true, perfect: true }).bpm).toBe(60);
});

test("continues at the tempo of the latest runs", () => {
  const runs = (...all: [number, boolean][]) =>
    tempoAfter(
      60,
      all.map(([bpm, clean]) => ({ bpm, clean })),
    );
  expect(runs()).toEqual({ bpm: 60, streak: 0 });
  expect(runs([60, true], [60, true], [60, true], [65, true])).toEqual({ bpm: 65, streak: 1 });
  // The player chose another tempo.
  expect(runs([60, true], [60, true], [90, true])).toEqual({ bpm: 90, streak: 1 });
});

test("ear exercises name the root and hide the rest, in an order hard to guess", () => {
  const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
  const strings = ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name));
  const patterns = [
    { id: "a", semitones: [4] },
    { id: "b", semitones: [3] },
  ];
  const steps = exerciseSteps(
    { kind: "ear", patterns },
    bass,
    { strings, a4Hz: 440 },
    {
      maxFret: 12,
      accidentals: false,
    },
  );
  const asked = steps.filter(({ guided }) => !guided);
  expect(steps).toHaveLength(2 * asked.length);
  expect(steps.filter(({ guided }) => guided).every((s) => s.semitones === 0 && s.first)).toBe(
    true,
  );
  expect(asked.every((s) => s.last && s.prompt === "ear")).toBe(true);
  const order = asked.map((s) => s.pattern).join("");
  expect(order).not.toMatch(/(.)\1\1\1/);
  expect(order).not.toContain("abababab");
  expect(order.replaceAll("a", "").length / order.length).toBeCloseTo(0.5, 0);
  const pulse = exerciseSteps(
    { kind: "pulse", notes: 8 },
    bass,
    { strings, a4Hz: 440 },
    {
      maxFret: 12,
      accidentals: false,
    },
  );
  expect(seriesOf(pulse)[0]).toHaveLength(8);
});

const series = (spec: ExerciseSpec, maxFret = 12) => {
  const strings = ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name));
  const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
  const options = { maxFret, accidentals: false, skippedNotes: [9] };
  return seriesOf(exerciseSteps(spec, bass, { strings, a4Hz: 440 }, options));
};

test("a figure keeps its rests, also at the end of the bar", () => {
  const [first = [], second = []] = series({ kind: "rhythm", figures: ["x-xx", "x-x-xx--"] });
  expect(gridOf(first, 4)).toEqual([0, null, 1, 2]);
  expect(gridOf(second, 4)).toEqual([0, null, 1, null, 2, 3, null, null]);
  const [pulse = []] = series({ kind: "pulse", notes: 5 });
  expect(gridOf(pulse, 4)).toEqual([0, 1, 2, 3, 4]);
});

test("a note during a rest counts, and the figure of another is not clean", () => {
  const slots = [0, 3, 6, 8, 11, 14];
  const figure = slots.map((slot) => ({ at: slot * SPACING, pitchClass: 4 }));
  const at = (list: number[]) => list.map((slot) => ({ midi: 28, attack: slot * SPACING + 0.1 }));
  expect(judgeTempo(figure, at(slots), SPACING).perfect).toBe(true);
  expect(judgeTempo(figure, at([0, 3, 4, 6, 8, 11, 14]), SPACING)).toMatchObject({
    right: 6,
    extra: 1,
    perfect: false,
  });
  expect(judgeTempo(figure, at([0, 2, 4, 6, 8, 10, 12, 14]), SPACING).clean).toBe(false);
});

test("fingers cross every string, within the zone of the player", () => {
  const frets = (list: ReturnType<typeof series>[number] = []) =>
    list.map(({ at }) => `${at[0]?.string}/${at[0]?.fret}`);
  const spec = { kind: "fingers", orders: [[1, 3, 2, 4]], fret: 5 } as const;
  const [run] = series(spec);
  expect(run?.map(({ finger }) => finger).slice(0, 4)).toEqual([1, 3, 2, 4]);
  expect(frets(run).slice(0, 5)).toEqual(["0/5", "0/7", "0/6", "0/8", "1/5"]);
  expect(run).toHaveLength(16);
  expect(frets(series(spec, 5)[0]).slice(0, 4)).toEqual(["0/2", "0/4", "0/3", "0/5"]);
  const shifts = { kind: "shifts", frets: [1, 5, 9] } as const;
  expect(frets(series(shifts)[0])).toEqual(Array.from({ length: 12 }, (_, i) => `0/${i + 1}`));
  expect(series(shifts, 5)).toEqual([]);
});

test("a line follows the chords, in parts of four bars", () => {
  const bar = (root: number, notes: (number | null)[]) => ({ root, chord: "7", notes });
  const blues = [0, 0, 0, 0, 5, 5].map((root) => bar(root, [0, 4, 7, null]));
  const [first = [], second = []] = series({ kind: "line", bars: blues });
  expect(first.map(({ pitchClass }) => pitchClass).slice(0, 4)).toEqual([0, 4, 7, 0]);
  expect(first.map(({ slot }) => slot).slice(0, 4)).toEqual([0, 1, 2, 4]);
  expect(gridOf(first, 4)).toHaveLength(16);
  expect(second.map(({ root }) => root)).toEqual([5, 5, 5, 5, 5, 5]);
  expect(second[0]).toMatchObject({ pitchClass: 5, chord: "7", semitones: 0 });
});

test("tells what was played instead of a note, and nothing of those that were right", () => {
  const played = play(() => 0).map((note, i) => (i === 2 ? { ...note, midi: 39 } : note));
  const others = playedInstead(asked, played, judgeTempo(asked, played, SPACING), SPACING);
  expect(others).toEqual([null, null, 39, null, null, null, null, null]);
});

test("tells the pace of who plays one note for each click where two go", () => {
  const every = (seconds: number) =>
    Array.from({ length: 6 }, (_, i) => ({ midi: 36, attack: seconds * i }));
  expect(paceOf(every(2 * SPACING), SPACING, 2)).toBe(1);
  expect(paceOf(every(SPACING / 2), SPACING, 1)).toBe(2);
  expect(paceOf(every(SPACING), SPACING, 2)).toBeNull();
  // A little faster is not another pace.
  expect(paceOf(every(0.8 * SPACING), SPACING, 2)).toBeNull();
});
