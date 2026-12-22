import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  exerciseSteps,
  judgeTempo,
  nextTempo,
  parseNote,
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
  expect(judgeTempo(beats, played.slice(1), 1)).toMatchObject({ right: 7, clean: false });
});

test("one late, one missing, one wrong or one extra note is not clean", () => {
  const late = judgeTempo(
    asked,
    play((i) => (i === 3 ? 0.25 : 0.1)),
    SPACING,
  );
  expect(late.clean).toBe(false);
  expect(late.notes[3]?.lateMs).toBeCloseTo(150, -1);
  const steady = play(() => 0.1);
  expect(judgeTempo(asked, steady.toSpliced(3, 1), SPACING)).toMatchObject({
    right: 7,
    clean: false,
  });
  const wrong = steady.with(2, { midi: 39, attack: 11.1 });
  expect(judgeTempo(asked, wrong, SPACING)).toMatchObject({ right: 7, extra: 1, clean: false });
  const extra = [...steady, { midi: 50, attack: 11.3 }];
  expect(judgeTempo(asked, extra, SPACING)).toMatchObject({ right: 8, extra: 1, clean: false });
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

test("three in a row change the tempo, within limits", () => {
  const after = (start: TempoLevel, ...runs: boolean[]) => runs.reduce(nextTempo, start);
  const start = { bpm: 60, streak: 0 };
  expect(after(start, true, true, true)).toEqual({ bpm: 65, streak: 0 });
  expect(after(start, true, true, false, true, true)).toEqual({ bpm: 60, streak: 2 });
  expect(after(start, false, false, false)).toEqual({ bpm: 55, streak: 0 });
  expect(after({ bpm: 40, streak: 0 }, false, false, false).bpm).toBe(40);
  expect(after({ bpm: 200, streak: 0 }, true, true, true).bpm).toBe(200);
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
