import type { ExerciseHistory } from "./skill.ts";

const DAY = 86_400_000;

/** Latest attempts that decide whether an exercise was passed. */
export const PASS_WINDOW = 10;
const PASS_RIGHT = 8;
/** With metronome each attempt is a whole series. */
const TEMPO_WINDOW = 5;
const TEMPO_RIGHT = 3;

/** From the latest attempt to the oldest. Once passed, it stays passed. */
export function isPassed(latest: readonly boolean[], tempo: boolean): boolean {
  const [size, needed] = tempo ? [TEMPO_WINDOW, TEMPO_RIGHT] : [PASS_WINDOW, PASS_RIGHT];
  return latest.slice(0, size).filter(Boolean).length >= needed;
}

export interface Unit {
  readonly id: string;
  readonly exercises: readonly string[];
}

export type UnitState = "locked" | "open" | "done";

/**
 * A unit is done with one exercise left to pass, so nobody gets stuck on it.
 * What needs a metronome does not hold it back either: a test cannot ask for it.
 * Passing one opens the next, and also the ones before.
 */
export function unitStates(
  units: readonly Unit[],
  passed: ReadonlySet<string>,
  playable: (exercise: string) => boolean = () => true,
  hasTempo: (exercise: string) => boolean = () => false,
): UnitState[] {
  const done = units.map(({ exercises }) => {
    const options = exercises.filter(playable);
    const needed = Math.max(1, options.length - 1);
    if (options.length === 0) return false;
    if (options.filter((id) => passed.has(id)).length >= needed) return true;
    const free = options.filter((id) => !hasTempo(id));
    return free.length > 0 && free.every((id) => passed.has(id));
  });
  // A unit that cannot be played with these settings does not block the path.
  const playableAt = units.map(({ exercises }) => exercises.some(playable));
  let open = done.lastIndexOf(true) + 1;
  while (open < units.length - 1 && !playableAt[open]) open++;
  return done.map((isDone, i) => (isDone ? "done" : i <= open ? "open" : "locked"));
}

export interface Candidate {
  readonly id: string;
  /** Kind of skill: a session changes from one to another. */
  readonly module: string;
  readonly passed: boolean;
  /** Belongs to the latest open unit. */
  readonly current: boolean;
  readonly past: ExerciseHistory | undefined;
}

/** An exercise already practised in this session. */
export interface Block {
  readonly id: string;
  readonly module: string;
  readonly passed: boolean;
  /** It went badly: something easier comes next. */
  readonly hard: boolean;
}

/** After a week, waiting longer does not make it more urgent. */
const WEEK = 7;
const NEVER_PASSED = 3;
const LEFT_BEHIND = 1.5;

/** Known for days: repeating it soon would be a formality. */
const SOLID_DAYS = 2;
const SOLID_MISSES = 0.1;

/** How much an exercise needs practice, whatever was just played. */
function need({ passed, current, past }: Candidate, now: number): number {
  const away = past ? Math.min(WEEK, Math.max(0, now - past.lastAt) / DAY) / WEEK : 1;
  if (!passed) return (current ? NEVER_PASSED : LEFT_BEHIND) + away;
  const misses = past && past.asked > 0 ? 1 - past.right / past.asked : 0;
  const isSolid = past !== undefined && past.days >= SOLID_DAYS && misses <= SOLID_MISSES;
  return 0.5 + 2 * away * (isSolid ? away : 1) + 2 * misses;
}

/**
 * What to practise next. Mixes new things with review, changes the kind of
 * skill, and never asks for the same exercise twice in a row if it can.
 */
export function chooseNext(
  candidates: readonly Candidate[],
  done: readonly Block[],
  now: number,
): Candidate | undefined {
  const last = done.at(-1);
  const others = candidates.filter(({ id }) => id !== last?.id);
  const score = (each: Candidate) => {
    const times = done.filter(({ id }) => id === each.id).length;
    let value = need(each, now) * 0.4 ** times;
    if (!last) return value;
    if (each.module === last.module) value *= 0.5;
    if (last.hard) value *= each.passed ? 3 : 0.5;
    else if (each.passed === last.passed) value *= 0.6;
    return value;
  };
  let best: Candidate | undefined;
  for (const each of others.length > 0 ? others : candidates) {
    if (!best || score(each) > score(best)) best = each;
  }
  return best;
}

export const DAILY_GOALS = 3;

/** The goals of a day. The same all day long if `now` is its start. */
export function dailyGoals(candidates: readonly Candidate[], now: number): Candidate[] {
  const goals: Candidate[] = [];
  while (goals.length < DAILY_GOALS) {
    const left = candidates.filter((each) => !goals.includes(each));
    const next = chooseNext(
      left,
      goals.map((goal) => ({ ...goal, hard: false })),
      now,
    );
    if (!next) break;
    goals.push(next);
  }
  return goals;
}

/** Answers, or series with metronome, that fulfil a goal. */
export const goalSize = (tempo: boolean) => (tempo ? 2 : 5);

const MINUTE = 60_000;
const LONGEST_BLOCK = 3 * MINUTE;

/** How long to stay on an exercise. Without `minutes` the session has no end. */
export function blockLength(minutes: number | null, played: number): number {
  if (minutes === null) return LONGEST_BLOCK;
  const total = minutes * MINUTE;
  const usual = Math.min(LONGEST_BLOCK, Math.max(MINUTE, total / DAILY_GOALS));
  return Math.min(usual, total - played);
}

/** A session does not start another exercise for less than this. */
export const SHORTEST_BLOCK = MINUTE / 2;

/** Days in a row with practice. Today still counts as pending. */
export function streak(days: readonly number[], today: number): number {
  const all = new Set(days);
  let day = all.has(today) ? today : today - 1;
  let count = 0;
  while (all.has(day--)) count++;
  return count;
}

const STUCK_AFTER = 8;
const STUCK_RIGHT = 2;

/** Insisting would only frustrate. Oldest answer first. */
export const isStuck = (answers: readonly boolean[]): boolean =>
  answers.length >= STUCK_AFTER &&
  answers.slice(-STUCK_AFTER).filter(Boolean).length <= STUCK_RIGHT;

const ENOUGH = 5;
const HELP_UNTIL = 0.8;

/** Whether to show where the notes are before asking them from memory. */
export function needsHelp(passed: boolean, answers: readonly boolean[]): boolean {
  const latest = answers.slice(-PASS_WINDOW);
  const right = latest.filter(Boolean).length;
  if (passed) return latest.length >= ENOUGH && right / latest.length < 0.6;
  return latest.length < ENOUGH || right / latest.length < HELP_UNTIL;
}
