import { exerciseSteps, hasSteps, isStepDone, stepKey, stepStates } from "@bassup/core";
import * as v from "valibot";
import { expect, test } from "vitest";
import {
  disciplineLibrary,
  disciplinesSchema,
  exerciseLibrary,
  tuningLibrary,
} from "../src/index.ts";

test("the disciplines teach every exercise", () => {
  const taught = disciplineLibrary.flatMap(({ steps }) => steps.map(({ exercise }) => exercise));
  expect([...new Set(taught)].toSorted()).toEqual(exerciseLibrary.map(({ id }) => id).toSorted());
});

test("learning whatever is open leads to everything", () => {
  const passed = new Set<string>();
  for (let day = 0; day < 100; day++) {
    for (const [id, states] of stepStates(disciplineLibrary, passed)) {
      const at = states.indexOf("open");
      const step = disciplineLibrary.find((each) => each.id === id)?.steps[at];
      if (step) passed.add(stepKey(step));
    }
  }
  for (const { steps } of disciplineLibrary) {
    for (const step of steps) expect(isStepDone(step, passed)).toBe(true);
  }
});

test("a beginner starts with the strings and the pulse", () => {
  const open = [...stepStates(disciplineLibrary, new Set())]
    .filter(([, states]) => states.includes("open"))
    .map(([id]) => id);
  expect(open).toEqual(["fretboard", "tempo"]);
});

test("the evaluation can be played in every tuning", () => {
  const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
  for (const { strings } of tuningLibrary) {
    for (const { exercise } of disciplineLibrary.flatMap(({ steps }) => steps)) {
      const found = exerciseLibrary.find(({ id }) => id === exercise);
      if (!found) throw new Error(exercise);
      const options = { maxFret: 12, accidentals: false, ...found.neck } as const;
      const neck = {
        maxFret: options.maxFret ?? 12,
        accidentals: options.accidentals ?? false,
      };
      expect(hasSteps(found, bass, { strings, a4Hz: 440 }, neck), exercise).toBe(true);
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
