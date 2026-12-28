import type { Step } from "./exercise.ts";
import { isFirstTime, lessonAgain, littleByLittle } from "./gradual.ts";
import { isPassed, needsHelp } from "./plan.ts";
import { type LastStep, resumeAt } from "./skill.ts";

/** What is known of the player before an exercise starts. */
export interface Start {
  readonly passed: boolean;
  /** Whether this was learned before. If it was not, it is taught little by little. */
  readonly isKnown: (step: Step) => boolean;
  /** Where it was left. */
  readonly last: LastStep | null;
  /** By ear, the guided note is the root: there is no exercise without it. */
  readonly isEar: boolean;
  /** An evaluation never helps. */
  readonly help: "auto" | "never";
}

/** Gives the steps of an exercise with an order, one by one and without end. */
export function createCourse(whole: readonly Step[], start: Start) {
  const { passed, isEar, help } = start;
  const isKnown = help === "never" ? () => true : start.isKnown;
  const steps = littleByLittle(whole, isKnown);
  const answers: boolean[] = [];
  /** The ones that tell whether it is known. */
  const counted: boolean[] = [];
  let position = resumeAt(steps, start.last);
  let skipsHelp = false;
  /** What was missed in the series of now. It is shown again when it ends, once. */
  let missed: Step | null = null;
  let repeating: Step[] = [];
  const repeated = new Set<Step>();

  const now = () => steps[position % steps.length];

  function showMissed() {
    const again = missed && lessonAgain(steps, steps.indexOf(missed));
    const first = again?.[0];
    missed = null;
    if (isEar || !again || !first || again.every(isKnown) || repeated.has(first)) return;
    repeated.add(first);
    repeating = again;
  }

  /** Leaves out what is only there to learn, when it is not needed. */
  function skipHelp() {
    if (isEar) return;
    for (let i = 0; i < steps.length; i++) {
      const step = now();
      if (!step?.guided && !step?.rehearsal && !step?.partial) return;
      // Parts that go together are as needed as each of them.
      if (step.guided && step.first && !step.rehearsal) {
        const isNew = position < steps.length && isFirstTime(steps, position, isKnown);
        skipsHelp = help === "never" || (!isNew && !needsHelp(passed, answers));
      }
      if (!skipsHelp) return;
      position++;
    }
  }

  return {
    steps,
    /** Oldest first. */
    answers,
    /** Leaves the rest of the series out. */
    skipSeries() {
      repeating = [];
      while (steps.length > 0 && !now()?.first) position++;
    },
    /** The next question does not belong to the same series. */
    atStart: () => steps.length === 0 || (repeating[0] ?? now())?.first === true,
    /** It will be shown again. */
    miss(step: Step) {
      missed ??= step;
    },
    answer(step: Step, right: boolean) {
      answers.push(right);
      if (!step.partial) counted.push(right);
      if (!right) missed ??= step;
    },
    /** Going on would only repeat what is known. */
    isDone: () => isPassed(counted.toReversed(), false),
    /** What comes after the step that was asked, in the same series. */
    ahead(): readonly Step[] {
      const coming =
        repeating.length > 0
          ? repeating
          : [...steps.slice(position % steps.length), ...steps.slice(0, position % steps.length)];
      const end = coming.findIndex(({ first }) => first);
      return end < 0 ? coming : coming.slice(0, end);
    },
    /** Null without an order. */
    next(): Step | null {
      if (missed && repeating.length === 0 && now()?.first) showMissed();
      const again = repeating.shift();
      if (again) return again;
      skipHelp();
      const step = now();
      position++;
      return step ?? null;
    },
  };
}
