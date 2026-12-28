import {
  createCourse,
  exerciseSteps,
  INSTRUMENTS,
  isPassed,
  itemKey,
  type LastStep,
  type NeckOptions,
  type Step,
} from "@bassup/core";
import { expect, it } from "vitest";
import { type Exercise, exercisesFor, tuningsFor } from "../src/index.ts";

/** Answers of a session: about a block of the plan of the day. */
const SESSION = 40;
const LONGEST = 1000;
const played = INSTRUMENTS.flatMap((on) =>
  exercisesFor(on)
    .filter(({ tempo, kind }) => !tempo && kind !== "random")
    .map((exercise) => ({ id: exercise.id, on, exercise })),
);

/** The same place, or a shape that is the same from any root. */
const lesson = ({ prompt, pattern, semitones, root, chord, pitchClass, at }: Step) =>
  pattern !== null && prompt !== "theory"
    ? `${pattern} ${semitones}`
    : `${pattern} ${root} ${chord} ${pitchClass} ${at[0]?.string}/${at[0]?.fret}`;

/** Someone who practises an exercise in several sessions, as the app keeps it. */
function student(
  exercise: Exercise,
  whole: readonly Step[],
  tuning: Parameters<typeof itemKey>[1],
) {
  const isEar = exercise.kind === "ear";
  /** A single note over the whole neck goes all at once, twice. */
  const isWhole = isEar || exercise.kind === "note";
  const seen = new Set<string>();
  const skills = new Set<string>();
  const counted: boolean[] = [];
  /** What was seen when it was passed. */
  let known = new Set<string>();
  const wrong = new Set<string>();
  let last: LastStep | null = null;
  let passed = false;

  return {
    known: () => known,
    wrong,
    isPassed: () => passed,
    /** `isRight` decides each answer. Returns what was played. */
    practise(isRight: () => boolean) {
      const course = createCourse(whole, {
        passed,
        isKnown: (step) => passed && skills.has(itemKey(exercise, tuning, step)),
        last,
        isEar,
        help: "auto",
      });
      let fresh = 0;
      let played = 0;
      while (course.answers.length < SESSION || !course.atStart()) {
        if (played++ > LONGEST) return void wrong.add("it never ends");
        const step = course.next();
        if (!step) throw new Error("no steps");
        if (step.first && step.prompt === "next") wrong.add("a series starts without a name");
        if (step.guided) {
          // The strings of a chord are one thing to learn.
          if (!seen.has(lesson(step)) && (step.first || !step.rings)) fresh++;
          seen.add(lesson(step));
          if (!isWhole && fresh > 4) wrong.add(`many new notes at once: ${lesson(step)}`);
          continue;
        }
        fresh = 0;
        if (!isEar) {
          const isKnown = seen.has(lesson(step)) || skills.has(itemKey(exercise, tuning, step));
          if (!isKnown) wrong.add(`never shown: ${lesson(step)}`);
        }
        const right = isRight();
        if (step.rehearsal) {
          if (!right) course.miss(step);
          continue;
        }
        course.answer(step, right);
        skills.add(itemKey(exercise, tuning, step));
        if (step.index !== null) last = { ...step, index: step.index };
        if (!step.partial) counted.unshift(right);
        if (passed || !isPassed(counted, false)) continue;
        passed = true;
        known = new Set(seen);
      }
    },
  };
}

const setups = (on: (typeof INSTRUMENTS)[number]) =>
  tuningsFor(on).flatMap(({ id, strings }) =>
    [false, true].map((accidentals) => ({
      name: `${id} ${accidentals}`,
      tuning: { strings, a4Hz: 440 },
      options: { maxFret: 12, accidentals } satisfies NeckOptions,
    })),
  );

it.each(played)("$id on the $on never asks for what was not played", ({ on, exercise }) => {
  const instrument = { kind: on, frets: 20, handedness: "right" } as const;
  for (const { tuning, options } of setups(on)) {
    const whole = exerciseSteps(exercise, instrument, tuning, options);
    const perfect = student(exercise, whole, tuning);
    for (let day = 0; day < 8; day++) perfect.practise(() => true);
    expect(perfect.isPassed()).toBe(true);
    expect([...perfect.wrong]).toEqual([]);
    if (exercise.kind !== "ear") {
      const end = whole.findIndex(({ last, guided }) => last && !guided);
      const series = whole.slice(0, end + 1).map(lesson);
      expect(series.filter((each) => !perfect.known().has(each))).toEqual([]);
    }
    // One mistake in four, always the same ones.
    const other = student(exercise, whole, tuning);
    let turn = 0;
    for (let day = 0; day < 8; day++) other.practise(() => (turn++ * 7) % 4 !== 0);
    expect([...other.wrong]).toEqual([]);
  }
});

it.each(played)("the second lap of $id on the $on is only from memory", ({ on, exercise }) => {
  if (exercise.kind === "ear") return;
  const instrument = { kind: on, frets: 20, handedness: "right" } as const;
  const tuning = { strings: tuningsFor(on)[0]?.strings ?? [], a4Hz: 440 };
  const whole = exerciseSteps(exercise, instrument, tuning, { maxFret: 12, accidentals: false });
  const course = createCourse(whole, {
    passed: false,
    isKnown: () => false,
    last: null,
    isEar: false,
    help: "auto",
  });
  const isAsked = ({ guided, rehearsal, partial }: Step) => !guided && !rehearsal && !partial;
  const lap = () => {
    const steps: Step[] = [];
    for (let step = course.next(); step; step = course.next()) {
      steps.push(step);
      if (!step.guided && !step.rehearsal) course.answer(step, true);
      if (isAsked(step) && step.index === whole.length - 1) break;
    }
    return steps;
  };
  const asked = whole.filter(isAsked).map(({ index }) => index);
  expect(
    lap()
      .filter(isAsked)
      .map(({ index }) => index),
  ).toEqual(asked);
  expect(lap().map(({ index }) => index)).toEqual(asked);
});
