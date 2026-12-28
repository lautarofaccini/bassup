import type { Exercise } from "@bassup/content";
import {
  afterLearning,
  createLearning,
  exerciseSteps,
  fretsFor,
  type ItemProgress,
  isFirstTime,
  isPassed,
  itemKey,
  lessonAgain,
  littleByLittle,
  type NeckQuestion,
  neckQuestions,
  needsHelp,
  questionKey,
  resumeAt,
  type Step,
  startingProgress,
} from "@bassup/core";
import type { Past } from "./progress.ts";
import { instrument, neckOptions, tuning } from "./settings.ts";

/** What random notes share. */
const RANDOM = {
  rehearsal: false,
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
  const whole = exerciseSteps(exercise, bass, tuned, options);
  const isLearning = help === "auto" && !past.passed;
  const steps = isLearning ? littleByLittle(whole) : whole;
  const skillOf = (each: NeckQuestion) =>
    past.skills.get(itemKey(exercise, tuned, { ...RANDOM, ...each }));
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
    (each) => help === "never" || past.passed || (skillOf(each)?.box ?? 0) > 0,
    weights,
  );
  const isEar = exercise.kind === "ear";
  /** From memory: by ear, the guided note is the root. */
  const from = steps.findIndex(({ first, guided }) => first && (isEar || !guided));
  const answers: boolean[] = [];
  const { lastStep } = past;
  let position = resumeAt(steps, lastStep);
  // It was passed the last time, so its steps are others now.
  if (position === 0 && lastStep && !isLearning) {
    position = resumeAt(steps, afterLearning(whole, lastStep));
  }
  let skipsHelp = false;
  /** What was missed in the series of now. It is shown again when it ends, once. */
  let missed: Step | null = null;
  let repeating: Step[] = [];
  const repeated = new Set<Step>();

  function showMissed() {
    const again = missed && lessonAgain(steps, steps.indexOf(missed));
    const first = again?.[0];
    missed = null;
    if (!isLearning || isEar || !again || !first || repeated.has(first)) return;
    repeated.add(first);
    repeating = again;
  }

  /** Leaves out the series with help when they are not needed. */
  function skipHelp() {
    // By ear, the guided note is the root: there is no exercise without it.
    if (isEar) return;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[position % steps.length];
      if (!step?.guided) return;
      if (step.first) {
        const isNew = isLearning && isFirstTime(steps, position % steps.length);
        skipsHelp = help === "never" || (!isNew && !needsHelp(past.passed, answers));
      }
      if (!skipsHelp) return;
      position++;
    }
  }

  return {
    answers,
    /** In order, or empty when it is random. */
    steps,
    /** Notes of each question: a scale is a single one. */
    size: steps.length === 0 ? 1 : steps.slice(from).findIndex(({ last }) => last) + 1,
    /** Leaves the rest of the series out. */
    skipSeries() {
      repeating = [];
      while (steps.length > 0 && !steps[position % steps.length]?.first) position++;
    },
    /** Place in the exercise, or null without an order. */
    indexOf(step: Step): number | null {
      const index = steps.indexOf(step);
      return index < 0 ? null : index;
    },
    /** The next question does not belong to the same series. */
    atStart: () =>
      steps.length === 0 || (repeating[0] ?? steps[position % steps.length])?.first === true,
    /** It will be shown again. */
    miss(step: Step) {
      missed ??= step;
    },
    answer(step: Step, right: boolean) {
      answers.push(right);
      if (!right) missed ??= step;
      learning.answer(questionOf(step), right);
    },
    /** It was asked without checking the answer. */
    follow: (step: Step) => learning.answer(questionOf(step), true),
    /** The player just met it, so it takes longer to find. */
    isNew: (step: Step) => steps.length === 0 && learning.isNew(questionOf(step)),
    /** Going on would only repeat what is known. */
    isDone(): boolean {
      if (steps.length > 0) return isPassed(answers.toReversed(), false);
      return learning.isDone() && answers.length >= ENOUGH && answers.slice(-ENOUGH).every(Boolean);
    },
    next(): Step {
      if (missed && repeating.length === 0 && steps[position % steps.length]?.first) showMissed();
      const again = repeating.shift();
      if (again) return again;
      skipHelp();
      const step = steps[position++ % steps.length];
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
