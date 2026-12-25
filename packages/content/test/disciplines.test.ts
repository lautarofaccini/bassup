import {
  exerciseSteps,
  hasSteps,
  INSTRUMENTS,
  isStepDone,
  stepKey,
  stepStates,
} from "@bassup/core";
import * as v from "valibot";
import { expect, test } from "vitest";
import {
  disciplineLibrary,
  disciplinesSchema,
  exerciseLibrary,
  tuningLibrary,
  tuningsFor,
} from "../src/index.ts";

test("the disciplines teach every exercise", () => {
  const taught = INSTRUMENTS.flatMap((kind) =>
    disciplineLibrary[kind].flatMap(({ steps }) => steps.map(({ exercise }) => exercise)),
  );
  expect([...new Set(taught)].toSorted()).toEqual(exerciseLibrary.map(({ id }) => id).toSorted());
});

test.each(INSTRUMENTS)("learning whatever is open leads to everything on a %s", (kind) => {
  const disciplines = disciplineLibrary[kind];
  const passed = new Set<string>();
  for (let day = 0; day < 100; day++) {
    for (const [id, states] of stepStates(disciplines, passed)) {
      const at = states.indexOf("open");
      const step = disciplines.find((each) => each.id === id)?.steps[at];
      if (step) passed.add(stepKey(step));
    }
  }
  for (const { steps } of disciplines) {
    for (const step of steps) expect(isStepDone(step, passed)).toBe(true);
  }
});

test.each([
  ["bass", ["fretboard", "tempo"]],
  ["guitar", ["fretboard", "tempo", "chords"]],
] as const)("what a beginner starts with on a %s", (kind, expected) => {
  const open = [...stepStates(disciplineLibrary[kind], new Set())]
    .filter(([, states]) => states.includes("open"))
    .map(([id]) => id);
  expect(open).toEqual(expected);
});

test.each(INSTRUMENTS)("the evaluation can be played in every tuning of a %s", (kind) => {
  const instrument = { kind, frets: 20, handedness: "right" } as const;
  for (const { strings } of tuningsFor(kind)) {
    for (const { exercise } of disciplineLibrary[kind].flatMap(({ steps }) => steps)) {
      const found = exerciseLibrary.find(({ id }) => id === exercise);
      if (!found) throw new Error(exercise);
      const options = { maxFret: 12, accidentals: false, ...found.neck } as const;
      const neck = {
        maxFret: options.maxFret ?? 12,
        accidentals: options.accidentals ?? false,
      };
      expect(hasSteps(found, instrument, { strings, a4Hz: 440 }, neck), exercise).toBe(true);
    }
  }
});

test("theory never tells the answer in the question, and asks for all of them", () => {
  const strings = tuningLibrary[0]?.strings ?? [];
  const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
  for (const exercise of exerciseLibrary.filter(({ kind }) => kind === "theory")) {
    const steps = exerciseSteps(
      exercise,
      bass,
      { strings, a4Hz: 440 },
      { maxFret: 12, accidentals: false },
    );
    const asked = steps.filter(({ guided }) => !guided);
    expect(asked.length).toBe(steps.length / 2);
    expect(new Set(asked.map(({ root, pattern }) => `${root}:${pattern}`)).size).toBe(asked.length);
    for (const step of asked) {
      expect(step).toMatchObject({ prompt: "theory", string: null, midi: null });
      expect(step.pitchClass).toBe(((step.root ?? 0) + (step.semitones ?? 0)) % 12);
    }
  }
});

test("rejects broken disciplines", () => {
  const name = { es: "a", en: "a" };
  const steps = [{ exercise: "octaves" }, { exercise: "thirds" }];
  const intervals = { id: "intervals", measures: name, needs: [], steps };
  const works = (list: unknown[]) => v.safeParse(disciplinesSchema, list).success;
  expect(works([intervals])).toBe(true);
  expect(works([intervals, intervals])).toBe(false);
  expect(works([{ ...intervals, id: "scales" }])).toBe(false);
  expect(works([{ ...intervals, needs: [{ discipline: "intervals", steps: 1 }] }])).toBe(false);
  expect(works([{ ...intervals, steps: [...steps, { exercise: "tritone", bpm: 60 }] }])).toBe(
    false,
  );
});
