import type { ExerciseSpec, Step } from "./exercise.ts";
import type { Tuning } from "./instrument.ts";
import type { ItemProgress } from "./neck-map.ts";

/** Leitner boxes: each time it is known, it waits longer to come back. */
export interface Skill {
  readonly box: number;
  readonly dueAt: number;
}

const DAY = 86_400_000;
/** Days until the next review, by box. */
const WAIT = [0, 1, 2, 4, 8, 16, 32];

/** Repeating it before it is due neither helps nor postpones it. */
export function review(skill: Skill | undefined, right: boolean, now: number): Skill {
  if (!right) return { box: 0, dueAt: now };
  if (skill && now < skill.dueAt) return skill;
  const box = Math.min((skill?.box ?? 0) + 1, WAIT.length - 1);
  return { box, dueAt: now + (WAIT[box] ?? 0) * DAY };
}

export type Level = "failed" | "learning" | "known";
const KNOWN_BOX = 3;

export const levelOf = ({ box }: Pick<Skill, "box">): Level =>
  box === 0 ? "failed" : box < KNOWN_BOX ? "learning" : "known";

/** What a session starts with: failed first, then due, new and known. */
export function startingProgress(skill: Skill | undefined, now: number): ItemProgress {
  const due = skill !== undefined && skill.dueAt <= now;
  const weight = !skill ? 1 : !due ? 0.3 : skill.box === 0 ? 4 : 2;
  return { asked: 0, right: 0, weight };
}

/** Item of a note on a string, whatever the string is called. */
export const noteItem = (tuning: Tuning, string: number, pitchClass: number) =>
  `string:${tuning.strings[string]?.midi}:${pitchClass}`;

/**
 * What is being learned, whatever the exercise. A note is tied to the open
 * string and not to its number, so tunings that share a string share it too.
 */
export function itemKey(
  spec: ExerciseSpec,
  tuning: Tuning,
  {
    string,
    pitchClass,
    pattern,
    semitones,
  }: Pick<Step, "string" | "pitchClass" | "pattern" | "semitones">,
): string {
  if (spec.kind === "ear") return `ear:${pattern}:${semitones}`;
  if (pattern !== null) return `pattern:${pattern}:${semitones}`;
  if (spec.kind === "cycle") return `cycle:${spec.semitones}:${pitchClass}`;
  const open = string === null ? "any" : tuning.strings[string]?.midi;
  // Following the frets in order says little about knowing the note.
  return `${spec.kind === "chromatic" ? "chromatic" : "string"}:${open}:${pitchClass}`;
}

/** The latest step answered in an exercise. */
export interface LastStep {
  readonly index: number;
  readonly string: number | null;
  readonly pitchClass: number;
}

/**
 * Where to go on: the next series, or the same one if it was left halfway.
 * From the start when the steps are not the same anymore.
 */
export function resumeAt(steps: readonly Step[], last: LastStep | null): number {
  const step = last ? steps[last.index] : undefined;
  if (!last || !step || step.guided) return 0;
  if (step.string !== last.string || step.pitchClass !== last.pitchClass) return 0;
  const next = steps.findIndex(({ guided }, i) => i > last.index && guided);
  const end = next === -1 ? steps.length : next;
  if (last.index === end - 1) return end % steps.length;
  const before = steps.slice(0, last.index);
  const guided = before.findLastIndex((each) => each.guided);
  return before.slice(0, guided + 1).findLastIndex((each) => !each.guided) + 1;
}

/** Latest attempts that tell how an exercise is going. */
export const RECENT = 20;
const LEARNED = 0.85;
/** Then it is worth checking again. */
const LEARNED_FOR = 7 * DAY;
/** Exercises in progress at the same time. */
const IN_PROGRESS = 3;

export interface ExerciseHistory {
  readonly exerciseId: string;
  /** Up to RECENT. */
  readonly asked: number;
  readonly right: number;
  /** Different days among them. */
  readonly days: number;
  readonly lastAt: number;
}

export function isLearned({ asked, right, days, lastAt }: ExerciseHistory, now: number): boolean {
  return asked >= RECENT && right / asked >= LEARNED && days > 1 && now - lastAt < LEARNED_FOR;
}

/**
 * What to practise now. Goes through the exercises in order, a few at a time,
 * and picks the one left the longest ago.
 */
export function suggestExercise<T extends { readonly id: string }>(
  exercises: readonly T[],
  history: readonly ExerciseHistory[],
  now: number,
): T | undefined {
  const of = ({ id }: T) => history.find(({ exerciseId }) => exerciseId === id);
  const lastAt = (exercise: T) => of(exercise)?.lastAt ?? 0;
  const oldest = (list: readonly T[]) => list.toSorted((a, b) => lastAt(a) - lastAt(b))[0];
  const pending = exercises.filter((exercise) => {
    const past = of(exercise);
    return !past || !isLearned(past, now);
  });
  return oldest(pending.slice(0, IN_PROGRESS)) ?? oldest(exercises);
}
