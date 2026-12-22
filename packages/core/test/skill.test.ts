import { expect, test } from "vitest";
import {
  type ExerciseHistory,
  type ExerciseSpec,
  exerciseSteps,
  type Instrument,
  itemKey,
  neckQuestions,
  parseNote,
  resumeAt,
  review,
  type Skill,
  startingProgress,
  suggestExercise,
  type Tuning,
} from "../src/index.ts";

const DAY = 86_400_000;
const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const tuning = (...names: string[]): Tuning => ({
  a4Hz: 440,
  strings: names.map((name) => parseNote(name) ?? expect.fail(name)),
});
const options = { maxFret: 12, accidentals: false };

test("what is known comes back later each time, and what is failed at once", () => {
  let now = 0;
  let skill: Skill | undefined;
  const waits = Array.from({ length: 7 }, () => {
    skill = review(skill, true, now);
    const wait = (skill.dueAt - now) / DAY;
    now = skill.dueAt;
    return wait;
  });
  expect(waits).toEqual([1, 2, 4, 8, 16, 32, 32]);
  expect(review(skill, true, now - 1)).toEqual(skill);
  expect(review(skill, false, now)).toEqual({ box: 0, dueAt: now });
});

test("a session asks first for what was failed", () => {
  const weight = (skill?: Skill) => startingProgress(skill, 10).weight;
  const failed = weight({ box: 0, dueAt: 5 });
  const due = weight({ box: 2, dueAt: 5 });
  const known = weight({ box: 2, dueAt: 50 });
  expect([failed, due, weight(), known]).toEqual(
    [failed, due, weight(), known].toSorted().reverse(),
  );
  expect(new Set([failed, due, weight(), known]).size).toBe(4);
});

test("tunings that share a string share what is known about it", () => {
  const spec: ExerciseSpec = { kind: "random" };
  const keys = (tuned: Tuning) =>
    neckQuestions(bass, tuned, options).map((q) =>
      itemKey(spec, tuned, { ...q, pattern: null, semitones: null }),
    );
  const c = keys(tuning("C1", "F1", "Bb1", "Eb2"));
  const drop = keys(tuning("Bb0", "F1", "Bb1", "Eb2"));
  expect(new Set(c).size).toBe(c.length);
  expect(drop.filter((key) => c.includes(key))).toHaveLength((drop.length / 4) * 3);
});

test("goes on with the next series, or repeats an unfinished one", () => {
  const standard = tuning("E1", "A1", "D2", "G2");
  const triad: ExerciseSpec = {
    kind: "pattern",
    patterns: [{ id: "p", semitones: [4, 7] }],
    back: false,
    fromRoot: false,
  };
  // Three notes with help and three from memory, for each root.
  const steps = exerciseSteps(triad, bass, standard, options);
  const left = (index: number) => ({ string: null, pitchClass: 0, ...steps[index], index });
  expect(resumeAt(steps, null)).toBe(0);
  expect(resumeAt(steps, left(5))).toBe(6);
  expect(resumeAt(steps, left(9))).toBe(6);
  expect(resumeAt(steps, left(10))).toBe(6);
  expect(resumeAt(steps, left(steps.length - 1))).toBe(0);
  expect(resumeAt(steps, { ...left(5), pitchClass: 1 })).toBe(0);
  expect(resumeAt(steps, { ...left(5), index: 9999 })).toBe(0);
});

test("suggests a few exercises in turn, and new ones as they are learned", () => {
  const exercises = ["a", "b", "c", "d"].map((id) => ({ id }));
  const now = 100 * DAY;
  const past = (exerciseId: string, daysAgo: number, more = {}): ExerciseHistory => ({
    exerciseId,
    asked: 20,
    right: 10,
    days: 2,
    lastAt: now - daysAgo * DAY,
    ...more,
  });
  const next = (...history: ExerciseHistory[]) => suggestExercise(exercises, history, now)?.id;
  const known = { right: 19 };
  expect(next()).toBe("a");
  expect(next(past("a", 0))).toBe("b");
  expect(next(past("a", 2), past("b", 1), past("c", 0))).toBe("a");
  expect(next(past("a", 2, known), past("b", 1), past("c", 0))).toBe("d");
  expect(next(past("a", 2, { ...known, days: 1 }), past("b", 1), past("c", 0))).toBe("a");
  expect(next(past("a", 8, known), past("b", 1), past("c", 0))).toBe("a");
  expect(next(...["a", "b", "c", "d"].map((id, i) => past(id, i, known)))).toBe("d");
  expect(suggestExercise([], [], now)).toBeUndefined();
});
