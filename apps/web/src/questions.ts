import type { Exercise } from "@bassup/content";
import {
  exerciseSteps,
  fretsFor,
  type ItemProgress,
  itemKey,
  neckQuestions,
  needsHelp,
  nextQuestion,
  questionKey,
  recordAnswer,
  resumeAt,
  type Step,
  startingProgress,
} from "@bassup/core";
import type { Past } from "./progress.ts";
import { instrument, neckOptions, tuning } from "./settings.ts";

/** What random notes share. */
const RANDOM = {
  midi: null,
  semitones: null,
  pattern: null,
  root: null,
  guided: false,
  prompt: "note",
  around: [],
  slot: null,
  chord: null,
  finger: null,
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
}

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
  const steps = exerciseSteps(exercise, bass, tuned, options);
  /** Decides what to ask when the order is random. */
  const weights = new Map(
    questions.map((each) => {
      const key = itemKey(exercise, tuned, { ...RANDOM, ...each });
      return [questionKey(each), startingProgress(past.skills.get(key), Date.now())];
    }),
  );
  const keyOf = ({ string, pitchClass }: Step) => questionKey({ string: string ?? 0, pitchClass });
  const answers: boolean[] = [];
  let position = resumeAt(steps, past.lastStep);
  let previous: ReturnType<typeof nextQuestion> | null = null;
  let skipsHelp = false;

  /** Leaves out the series with help when they are not needed. */
  function skipHelp() {
    // By ear, the guided note is the root: there is no exercise without it.
    if (exercise.kind === "ear") return;
    for (let i = 0; i < steps.length; i++) {
      const step = steps[position % steps.length];
      if (!step?.guided) return;
      if (step.first) skipsHelp = help === "never" || !needsHelp(past.passed, answers);
      if (!skipsHelp) return;
      position++;
    }
  }

  return {
    answers,
    /** Place in the exercise, or null without an order. */
    indexOf(step: Step): number | null {
      const index = steps.indexOf(step);
      return index < 0 ? null : index;
    },
    /** The next question does not belong to the same series. */
    atStart: () => steps.length === 0 || steps[position % steps.length]?.first === true,
    answer(step: Step, right: boolean) {
      answers.push(right);
      weights.set(keyOf(step), recordAnswer(weights.get(keyOf(step)), right));
    },
    next(): Step {
      skipHelp();
      const step = steps[position++ % steps.length];
      if (step) return step;
      previous = nextQuestion(questions, weights, previous);
      const { string } = previous;
      const at = fretsFor(bass, tuned, previous, Math.max(12, options.maxFret)).map((fret) => ({
        string,
        fret,
      }));
      return { ...RANDOM, ...previous, at };
    },
  };
}
