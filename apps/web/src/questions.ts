import type { Exercise } from "@bassup/content";
import {
  createCourse,
  createLearning,
  exerciseSteps,
  fretsFor,
  type ItemProgress,
  itemKey,
  type NeckQuestion,
  neckQuestions,
  questionKey,
  type Step,
  startingProgress,
} from "@bassup/core";
import type { Past } from "./progress.ts";
import { instrument, neckOptions, tuning } from "./settings.ts";

/** What random notes share. */
const RANDOM = {
  rehearsal: false,
  partial: false,
  index: null,
  midi: null,
  semitones: null,
  pattern: null,
  root: null,
  prompt: "note",
  around: [],
  slot: null,
  chord: null,
  shape: null,
  rings: false,
  finger: null,
  how: null,
  first: true,
  last: true,
} as const;

/** By name, as the summary shows it. */
export type Progress = ReadonlyMap<string, ItemProgress>;

/** What was done with an exercise. */
export interface Result {
  readonly progress: Progress;
  /** Oldest first. With metronome, one for each series. */
  readonly answers: readonly boolean[];
  /** Time playing, without the pauses. */
  readonly ms: number;
}

/** When to go on to another exercise. */
export interface Limit {
  readonly ms: number;
  readonly answers: number;
  /** Goes on as soon as nothing is left to learn. */
  readonly early: boolean;
}

/** An exercise that went well ends after this many answers, at least. */
const ENOUGH = 6;

/** Longer than this on a question, nobody is playing. */
const AWAY = 30_000;

/** Adds up the time playing. */
export function createClock() {
  let ms = 0;
  let from = performance.now();
  return {
    tick(): number {
      const now = performance.now();
      ms += Math.min(AWAY, now - from);
      from = now;
      return ms;
    },
  };
}

/** Gives the questions of an exercise one by one, without end. */
export function createQuestions(exercise: Exercise, past: Past, help: "auto" | "never") {
  const bass = instrument();
  const tuned = tuning();
  const options = neckOptions(exercise);
  const questions = neckQuestions(bass, tuned, options);
  const isEar = exercise.kind === "ear";
  /** What was never asked is taught, also in an exercise that is passed. */
  const wasLearned = (key: string) => past.passed && (past.isEvaluated || past.skills.has(key));
  const course = createCourse(exerciseSteps(exercise, bass, tuned, options), {
    passed: past.passed,
    isKnown: (step) => wasLearned(itemKey(exercise, tuned, step)),
    last: past.lastStep,
    isEar,
    help,
  });
  const { steps, answers } = course;
  const keyOf = (each: NeckQuestion) => itemKey(exercise, tuned, { ...RANDOM, ...each });
  const skillOf = (each: NeckQuestion) => past.skills.get(keyOf(each));
  /** Decides what to ask when the order is random. */
  const weights = new Map(
    questions.map((each) => {
      return [questionKey(each), startingProgress(skillOf(each), Date.now())];
    }),
  );
  const questionOf = ({ string, pitchClass }: Step) => ({ string: string ?? 0, pitchClass });
  const lowestFret = (each: NeckQuestion) => fretsFor(bass, tuned, each)[0] ?? 0;
  /** A test asks for everything. */
  const learning = createLearning(
    questions.toSorted((a, b) => a.string - b.string || lowestFret(a) - lowestFret(b)),
    (each) => help === "never" || wasLearned(keyOf(each)) || (skillOf(each)?.box ?? 0) > 0,
    weights,
  );
  /** From memory: by ear, the guided note is the root. */
  const from = steps.findIndex(({ first, guided }) => first && (isEar || !guided));

  return {
    answers,
    /** In order, or empty when it is random. */
    steps,
    /** Notes of each question: a scale is a single one. */
    size: steps.length === 0 ? 1 : steps.slice(from).findIndex(({ last }) => last) + 1,
    skipSeries: course.skipSeries,
    atStart: course.atStart,
    ahead: course.ahead,
    miss: course.miss,
    answer(step: Step, right: boolean) {
      course.answer(step, right);
      learning.answer(questionOf(step), right);
    },
    /** It was asked without checking the answer. */
    follow: (step: Step) => learning.answer(questionOf(step), true),
    /** The player just met it, so it takes longer to find. */
    isNew: (step: Step) => steps.length === 0 && learning.isNew(questionOf(step)),
    /** Going on would only repeat what is known. */
    isDone(): boolean {
      if (steps.length > 0) return course.isDone();
      return learning.isDone() && answers.length >= ENOUGH && answers.slice(-ENOUGH).every(Boolean);
    },
    next(): Step {
      const step = course.next();
      if (step) return step;
      const { question, guided } = learning.next();
      const { string } = question;
      // The lesson is about the closest one. An answer may be anywhere.
      const highest = guided ? options.maxFret : Math.max(12, options.maxFret);
      const at = fretsFor(bass, tuned, question, highest).map((fret) => ({ string, fret }));
      return { ...RANDOM, ...question, guided, at };
    },
  };
}
