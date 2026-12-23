import { hasSteps } from "@bassup/core";
import * as v from "valibot";
import { expect, it } from "vitest";
import {
  exerciseLibrary,
  exerciseLibrarySchema,
  MODULES,
  patternName,
  tuningLibrary,
} from "../src/index.ts";

it.each(exerciseLibrary)("$id can be played in every tuning", (exercise) => {
  for (const { strings } of tuningLibrary) {
    const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
    const options = { maxFret: 12, accidentals: false };
    expect(hasSteps(exercise, bass, { strings, a4Hz: 440 }, options)).toBe(true);
  }
});

it("has exercises in every module and a name for every pattern", () => {
  for (const module of MODULES) expect(exerciseLibrary.some((e) => e.module === module)).toBe(true);
  for (const exercise of exerciseLibrary) {
    if (exercise.kind !== "pattern" && exercise.kind !== "ear") continue;
    for (const { id } of exercise.patterns) expect(patternName(id)).toBeDefined();
  }
});

it("rejects broken content", () => {
  const good = {
    id: "x",
    module: "scales",
    name: { es: "x", en: "x" },
    kind: "pattern",
    patterns: [{ id: "octave", semitones: [12] }],
  };
  const works = (list: unknown[]) => v.safeParse(exerciseLibrarySchema, list).success;
  expect(works([good])).toBe(true);
  expect(works([good, good])).toBe(false);
  expect(works([{ ...good, kind: "other" }])).toBe(false);
  const { patterns: _, ...rest } = good;
  const rhythm = (figure: string) =>
    works([{ ...rest, kind: "rhythm", tempo: { bpm: 60, notesPerBeat: 2 }, figures: [figure] }]);
  expect(rhythm("x-xxx-x-")).toBe(true);
  expect(rhythm("-xxxx-x-")).toBe(false);
  expect(rhythm("x-xx")).toBe(false);
  expect(works([{ ...good, patterns: [{ id: "unnamed", semitones: [12] }] }])).toBe(false);
  expect(works([{ ...good, patterns: [{ id: "octave", semitones: [7, 4] }] }])).toBe(false);
});
