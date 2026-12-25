import { exerciseSteps, hasSteps, INSTRUMENTS, pitchClassName } from "@bassup/core";
import * as v from "valibot";
import { expect, it } from "vitest";
import {
  exerciseLibrary,
  exerciseLibrarySchema,
  exercisesFor,
  MODULES,
  patternName,
  tuningsFor,
} from "../src/index.ts";

const played = INSTRUMENTS.flatMap((kind) =>
  exercisesFor(kind).map((each) => ({ ...each, on: kind })),
);

it.each(played)("$id can be played in every tuning of the $on", ({ on, ...exercise }) => {
  for (const { id, strings } of tuningsFor(on)) {
    const instrument = { kind: on, frets: 20, handedness: "right" } as const;
    const options = { maxFret: 12, accidentals: false };
    expect(hasSteps(exercise, instrument, { strings, a4Hz: 440 }, options), id).toBe(true);
  }
});

it("asks for the chords that the shapes say, in standard tuning", () => {
  const guitar = { kind: "guitar", frets: 20, handedness: "right" } as const;
  const tuning = { strings: tuningsFor("guitar")[0]?.strings ?? [], a4Hz: 440 };
  const names = exerciseLibrary
    .filter(({ kind }) => kind === "chords")
    .flatMap((each) => exerciseSteps(each, guitar, tuning, { maxFret: 12, accidentals: false }))
    .flatMap(({ shape }) =>
      shape ? [`${pitchClassName(shape.root, "american")}${shape.chord}`] : [],
    );
  expect([...new Set(names)].join(" ")).toBe(
    "Em Am E A D Dm C G E5 A5 G5 C5 F5 D5 A7 D7 E7 G7 C7 B7 F Bm Fm A#/Bb Cm",
  );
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
