import {
  createCourse,
  exerciseSteps,
  INSTRUMENTS,
  isPassed,
  itemKey,
  type LastStep,
  type NeckOptions,
  noteItem,
  pitchClassOf,
  type Step,
} from "@bassup/core";
import { expect, it } from "vitest";
import { type Exercise, exercisesFor, tuningsFor } from "../src/index.ts";

/** Answers of a session: about a block of the plan of the day. */
const SESSION = 40;
interface Session {
  /** Ends when a series starts, after this many answers. */
  readonly answers?: number;
  /** Ends as soon as it goes well, as in the plan of the day. */
  readonly early?: boolean;
}
const LONGEST = 1000;
const played = INSTRUMENTS.flatMap((on) =>
  exercisesFor(on)
    .filter(({ tempo, kind }) => !tempo && kind !== "random")
    .map((exercise) => ({ id: exercise.id, on, exercise })),
);

/** The same place, a shape that is the same from any root, or a whole chord. */
const lesson = ({ prompt, pattern, semitones, root, chord, pitchClass, at }: Step) => {
  if (chord !== null) return `${root} ${chord}`;
  return pattern !== null && prompt !== "theory"
    ? `${pattern} ${semitones}`
    : `${pattern} ${root} ${pitchClass} ${at[0]?.string}/${at[0]?.fret}`;
};

/** Someone who practises an exercise in several sessions, as the app keeps it. */
function student(
  exercise: Exercise,
  whole: readonly Step[],
  tuning: Parameters<typeof itemKey>[1],
  /** What was learned in other exercises. */
  before: Iterable<string> = [],
) {
  const isEar = exercise.kind === "ear";
  /** A single note over the whole neck goes all at once, twice. */
  const isWhole = isEar || exercise.kind === "note";
  const seen = new Set<string>();
  const asked = new Set<string>();
  const skills = new Set<string>(before);
  const counted: boolean[] = [];
  /** What was seen when it was passed. */
  let known = new Set<string>();
  const wrong = new Set<string>();
  /** With help, once the exercise was passed and all of it was asked. */
  const shownAgain = new Set<string>();
  let last: LastStep | null = null;
  let passed = false;

  return {
    known: () => known,
    wrong,
    shownAgain,
    asked,
    skills,
    isPassed: () => passed,
    /** `isRight` decides each answer. */
    practise(isRight: () => boolean, { answers = SESSION, early = false }: Session = {}) {
      const course = createCourse(whole, {
        passed,
        isKnown: (step) => passed && skills.has(itemKey(exercise, tuning, step)),
        last,
        isEar,
        help: "auto",
      });
      const wasPassed = passed;
      let isUseful = false;
      let fresh = 0;
      let played = 0;
      while (course.answers.length < answers || !course.atStart()) {
        if (early && course.answers.length > 0 && course.atStart() && course.isDone()) return;
        if (played++ > LONGEST) return void wrong.add("it never ends");
        const step = course.next();
        if (!step) throw new Error("no steps");
        if (step.first && step.prompt === "next") wrong.add("a series starts without a name");
        if (step.guided) {
          // The strings of a chord are one thing to learn.
          if (step.first) isUseful = false;
          // Each part is seen by itself, and the player starts it.
          if (step.first && !step.last) fresh = 0;
          isUseful ||= !asked.has(lesson(step));
          if (step.last && wasPassed && !isUseful && !step.rehearsal) shownAgain.add(lesson(step));
          if (!seen.has(lesson(step))) fresh++;
          seen.add(lesson(step));
          if (!isWhole && fresh > 4) wrong.add(`many new notes at once: ${lesson(step)}`);
          continue;
        }
        fresh = 0;
        if (!isEar) {
          // In theory the root does not matter.
          const isKnown = step.prompt === "theory" && skills.has(itemKey(exercise, tuning, step));
          if (!isKnown && !seen.has(lesson(step))) wrong.add(`never shown: ${lesson(step)}`);
        }
        const right = isRight();
        if (step.rehearsal) {
          if (!right) course.miss(step);
          continue;
        }
        course.answer(step, right);
        asked.add(lesson(step));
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
    expect([...perfect.shownAgain]).toEqual([]);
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

const instrumentOf = (kind: (typeof INSTRUMENTS)[number]) =>
  ({ kind, frets: 20, handedness: "right" }) as const;

it.each(played)("short days of $id on the $on also go on", ({ on, exercise }) => {
  const [{ tuning, options } = expect.fail()] = setups(on);
  const whole = exerciseSteps(exercise, instrumentOf(on), tuning, options);
  for (const answers of [1, 4, 7, 10, 15, 20]) {
    const slow = student(exercise, whole, tuning);
    for (let day = 0; day < 60 && !slow.isPassed(); day++) slow.practise(() => true, { answers });
    expect({ answers, isPassed: slow.isPassed() }).toEqual({ answers, isPassed: true });
    expect([...slow.wrong]).toEqual([]);
  }
});

it.each(played)("days that go well get to all of $id on the $on", ({ on, exercise }) => {
  const [{ tuning, options } = expect.fail()] = setups(on);
  const whole = exerciseSteps(exercise, instrumentOf(on), tuning, options);
  const good = student(exercise, whole, tuning);
  for (let day = 0; day < 60; day++) good.practise(() => true, { early: true });
  const all = new Set(whole.flatMap((step) => (step.guided ? [] : [lesson(step)])));
  expect([...all].filter((each) => !good.asked.has(each))).toEqual([]);
  expect([...good.wrong]).toEqual([]);
});

it("knowing the open strings does not count as knowing fret 12", () => {
  const [{ tuning, options } = expect.fail()] = setups("bass");
  const { exercise } = played.find(({ id }) => id === "dots") ?? expect.fail();
  const open = tuning.strings.map(({ midi }, i) => noteItem(tuning, i, pitchClassOf(midi)));
  const whole = exerciseSteps(exercise, instrumentOf("bass"), tuning, options);
  const next = student(exercise, whole, tuning, open);
  for (let day = 0; day < 10; day++) next.practise(() => true);
  expect(next.asked.size).toBe(new Set(whole.map(lesson)).size);
  expect([...next.wrong]).toEqual([]);
});

it.each(played.filter(({ exercise }) => exercise.kind === "chords"))(
  "a chord of $id that is missed is shown again",
  ({ on, exercise }) => {
    const [{ tuning, options } = expect.fail()] = setups(on);
    const whole = exerciseSteps(exercise, instrumentOf(on), tuning, options);
    const course = createCourse(whole, {
      passed: true,
      isKnown: () => false,
      last: null,
      isEar: false,
      help: "auto",
    });
    const next = () => course.next() ?? expect.fail();
    let step = next();
    while (step.guided || step.rehearsal || step.partial) step = next();
    course.answer(step, false);
    const again = [next()];
    while (again.at(-1)?.guided) again.push(next());
    expect(again.map(({ guided }) => guided)).toEqual([...step.at.map(() => true), false]);
    expect(new Set(again.map(lesson))).toEqual(new Set([lesson(step)]));
    expect(again.at(-1)?.rehearsal).toBe(true);
  },
);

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
