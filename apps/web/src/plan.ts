import {
  type DisciplineInfo,
  disciplineLibrary,
  type Exercise,
  exerciseLibrary,
  exercisesFor,
} from "@bassup/content";
import {
  type Candidate,
  dailyGoals,
  type ExerciseHistory,
  goalSize,
  hasFixed,
  hasSteps,
  stepStates,
  streak,
  weakestFirst,
} from "@bassup/core";
import { SONG } from "@bassup/db";
import { createMemo, createRoot } from "solid-js";
import { history, type Training, training } from "./progress.ts";
import { instrument, neckOptions, settings, tuning } from "./settings.ts";

const DAY = 86_400_000;

/** What there is to learn with the instrument in use. */
export const disciplines = (): readonly DisciplineInfo[] => disciplineLibrary[settings.instrument];

export const exerciseOf = (id: string): Exercise | undefined =>
  exerciseLibrary.find((each) => each.id === id);

/** Looks at the whole neck for each exercise: only again when a setting changes. */
const playableIds = createRoot(() =>
  createMemo(() => {
    const [kind, tuned] = [instrument(), tuning()];
    const all = exercisesFor(settings.instrument);
    return new Set(
      all.filter((each) => hasSteps(each, kind, tuned, neckOptions(each))).map(({ id }) => id),
    );
  }),
);

export const isPlayable = ({ id }: Exercise): boolean => playableIds().has(id);

/** Percent of right answers lately, or undefined if none was heard. */
export function recentScore({ id }: Exercise): number | undefined {
  const past = history().find(({ exerciseId }) => exerciseId === id);
  return past && past.asked > 0 ? Math.round((100 * past.right) / past.asked) : undefined;
}

const LATER = { passed: false, current: false } as const;

/** What depends on what the player knows. */
export function readLevels(passed: ReadonlySet<string>) {
  const playable = playableIds();
  const states = stepStates(disciplines(), passed, (id) => playable.has(id));
  const statesOf = ({ id }: DisciplineInfo) => states.get(id) ?? [];
  const candidates = (past: readonly ExerciseHistory[]): Candidate[] => {
    const ready = disciplines().flatMap((discipline) => {
      const now = statesOf(discipline);
      const next = discipline.steps[now.indexOf("open")]?.exercise;
      const known = discipline.steps
        .map(({ exercise }, i) => ({ exercise, state: now[i] }))
        .filter(({ state }) => state !== "locked");
      return [...new Set(known.map(({ exercise }) => exercise))]
        .filter((id) => playable.has(id))
        .map((id) => ({
          id,
          module: discipline.id,
          passed: known.every(({ exercise, state }) => exercise !== id || state === "done"),
          current: id === next,
          past: past.find(({ exerciseId }) => exerciseId === id),
        }));
    });
    // What comes later on counts too, once the player tried it.
    const early = past.flatMap((each): Candidate[] => {
      const exercise = exerciseOf(each.exerciseId);
      if (!exercise || !playable.has(exercise.id)) return [];
      if (ready.some(({ id }) => id === exercise.id)) return [];
      return [{ ...LATER, id: exercise.id, module: exercise.module, past: each }];
    });
    return [...ready, ...early];
  };
  /** Steps known, whatever their order. */
  const doneOf = (discipline: DisciplineInfo) =>
    statesOf(discipline).filter((state) => state === "done").length;
  /** What the evaluation asks for, easiest first. */
  const probesOf = ({ steps }: DisciplineInfo) =>
    steps.filter(({ probe, exercise }) => probe && playable.has(exercise));
  return { playable, statesOf, candidates, doneOf, probesOf };
}

/** Disciplines to evaluate. Without its base, the next one is not asked for. */
export function pendingDisciplines(training: Training): DisciplineInfo[] {
  const { assessed } = training.journey;
  const { doneOf, probesOf } = readLevels(passedIds(training));
  const isUnknown = (id: string) =>
    assessed.includes(id) && disciplines().some((each) => each.id === id && doneOf(each) === 0);
  return disciplines().filter(
    (each) =>
      probesOf(each).length > 0 &&
      !assessed.includes(each.id) &&
      !each.needs.some(({ discipline }) => isUnknown(discipline)),
  );
}

/** Steps known, of any discipline, of who is not new to the instrument. */
const EXPERIENCED = 4;

export function isExperienced(): boolean {
  const { doneOf } = readLevels(passedIds(training()));
  return disciplines().reduce((sum, each) => sum + doneOf(each), 0) >= EXPERIENCED;
}

export const passedIds = ({ journey }: Training) =>
  new Set(journey.passed.map(({ exerciseId }) => exerciseId));

export interface Goal {
  /** Null while it is free: anything that the player wants. */
  readonly exercise: Exercise | null;
  readonly free: boolean;
  readonly done: boolean;
  /** A tablature was practised instead. */
  readonly bySong: boolean;
}
/** Passes over a tablature that fulfil a goal. */
const SONG_PASSES = 2;

/**
 * What is needed most, and one that the player chooses. They come from how the day started,
 * so they do not change during it.
 */
export function goalsOf({ since, before, journey }: Training): Goal[] {
  const passed = journey.passed.filter(({ at }) => at < since).map(({ exerciseId }) => exerciseId);
  const { candidates } = readLevels(new Set(passed));
  const answersOf = (id: string) =>
    journey.practised.find(({ exerciseId }) => exerciseId === id)?.answers ?? 0;
  const isDone = (exercise: Exercise) =>
    answersOf(exercise.id) >= goalSize(exercise.tempo !== undefined);
  const goals = dailyGoals(candidates(before), since).flatMap(({ id }): Goal[] => {
    const exercise = exerciseOf(id);
    return exercise ? [{ exercise, free: false, done: isDone(exercise), bySong: false }] : [];
  });
  if (goals.length === 0) return [];
  const others = journey.practised.flatMap(({ exerciseId }) => exerciseOf(exerciseId) ?? []);
  const own = others.find(
    (each) => isDone(each) && !goals.some(({ exercise }) => exercise === each),
  );
  goals.push({ exercise: own ?? null, free: true, done: own !== undefined, bySong: false });
  const last = answersOf(SONG) >= SONG_PASSES ? goals.findLastIndex(({ done }) => !done) : -1;
  return goals.map((goal, i) => (i === last ? { ...goal, done: true, bySong: true } : goal));
}

/** What a session of this length has whatever the player chooses: the goals still to do. */
export const fixedFor = (minutes: number | null): Exercise[] =>
  hasFixed(minutes)
    ? goalsOf(training()).flatMap(({ exercise, free, done }) =>
        exercise && !free && !done ? [exercise] : [],
      )
    : [];

const readyNow = () => readLevels(passedIds(training())).candidates(history());

/** Any exercise can be chosen, also those that come later on. */
export function candidatesOf(ids: readonly string[]): Candidate[] {
  const ready = readyNow();
  return ids.flatMap((id) => {
    const exercise = exerciseOf(id);
    if (!exercise) return [];
    const module = exercise.module;
    return ready.find((each) => each.id === id) ?? { ...LATER, id, module, past: undefined };
  });
}

/** From the weakest. What was never played goes after what goes badly. */
export const weakest = (): Exercise[] => {
  const ids = weakestFirst(readyNow(), Date.now()).map(({ id }) => id);
  return [...new Set(ids)].flatMap((id) => exerciseOf(id) ?? []);
};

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
