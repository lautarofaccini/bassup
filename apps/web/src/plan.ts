import { type Exercise, exerciseLibrary, learningPath } from "@bassup/content";
import {
  type Candidate,
  dailyGoals,
  type ExerciseHistory,
  goalSize,
  hasSteps,
  streak,
  type UnitState,
  unitStates,
} from "@bassup/core";
import { history, type Training } from "./progress.ts";
import { instrument, neckOptions, tuning } from "./settings.ts";

const DAY = 86_400_000;

export type Unit = (typeof learningPath)[number];

export const exerciseOf = (id: string): Exercise | undefined =>
  exerciseLibrary.find((each) => each.id === id);

export const isPlayable = (exercise: Exercise): boolean =>
  hasSteps(exercise, instrument(), tuning(), neckOptions(exercise));

/** Percent of right answers lately, or undefined if none was heard. */
export function recentScore({ id }: Exercise): number | undefined {
  const past = history().find(({ exerciseId }) => exerciseId === id);
  return past && past.asked > 0 ? Math.round((100 * past.right) / past.asked) : undefined;
}

/** Everything about the path that depends on what the player did. */
export function readPath(passed: ReadonlySet<string>) {
  const playable = new Set(exerciseLibrary.filter(isPlayable).map(({ id }) => id));
  const states = unitStates(
    learningPath,
    passed,
    (id) => playable.has(id),
    (id) => exerciseOf(id)?.tempo !== undefined,
  );
  const last = states.findLastIndex((state) => state !== "locked");
  const candidates = (past: readonly ExerciseHistory[]): Candidate[] =>
    learningPath.flatMap(({ exercises }, unit) =>
      exercises.flatMap((id) => {
        const exercise = exerciseOf(id);
        if (!exercise || !playable.has(id) || states[unit] === "locked") return [];
        return {
          id,
          module: exercise.module,
          passed: passed.has(id),
          current: unit === last,
          past: past.find(({ exerciseId }) => exerciseId === id),
        };
      }),
    );
  return { playable, states, candidates };
}

export const passedIds = ({ journey }: Training) =>
  new Set(journey.passed.map(({ exerciseId }) => exerciseId));

export interface Goal {
  readonly exercise: Exercise;
  readonly done: boolean;
}

/** The goals come from how the day started, so they do not change during it. */
export function goalsOf({ since, before, journey }: Training): Goal[] {
  const passed = journey.passed.filter(({ at }) => at < since).map(({ exerciseId }) => exerciseId);
  const { candidates } = readPath(new Set(passed));
  return dailyGoals(candidates(before), since).flatMap(({ id }) => {
    const exercise = exerciseOf(id);
    if (!exercise) return [];
    const { answers = 0 } = journey.practised.find(({ exerciseId }) => exerciseId === id) ?? {};
    return { exercise, done: answers >= goalSize(exercise.tempo !== undefined) };
  });
}

/** Units that were locked and now are not. */
export function openedUnits(before: readonly UnitState[], now: readonly UnitState[]): Unit[] {
  return learningPath.filter((_, i) => before[i] === "locked" && now[i] !== "locked");
}

/** The latest seven days, today last. */
export function week({ since, journey }: Training) {
  const offset = new Date(since).getTimezoneOffset() * 60_000;
  const today = Math.floor((since - offset) / DAY);
  return {
    streak: streak(journey.days, today),
    days: Array.from({ length: 7 }, (_, i) => {
      const day = today - 6 + i;
      return { date: new Date(day * DAY), practised: journey.days.includes(day) };
    }),
  };
}
