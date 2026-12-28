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

export interface Candidate {
  readonly id: string;
  /** Its discipline: a session changes from one to another. */
  readonly module: string;
  readonly passed: boolean;
  /** The next one of its discipline. */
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
/** What goes badly comes before what is new. */
const WEAK = 4;
/** One bad answer alone does not make an exercise a weak one. */
const DOUBT = 2;
/** With more wrong answers than this it goes badly. To pass it takes less. */
const WEAK_MISSES = 0.25;

/** Known for days: repeating it soon would be a formality. */
const SOLID_DAYS = 2;
const SOLID_MISSES = 0.1;

/** How much less wanted a discipline is, each time that it was practised in the session. */
const SEEN = 0.5;

/** Part of the latest answers that were wrong. */
const missesOf = (past: ExerciseHistory | undefined): number =>
  past ? (past.asked - past.right) / (past.asked + DOUBT) : 0;

/** How much an exercise needs practice, whatever was just played. */
function need({ passed, current, past }: Candidate, now: number): number {
  // Known from an evaluation and never practised: it was just checked.
  const never = passed ? 0 : 1;
  const away = past ? Math.min(WEEK, Math.max(0, now - past.lastAt) / DAY) / WEEK : never;
  const misses = missesOf(past);
  if (!passed) return (current ? NEVER_PASSED : LEFT_BEHIND) + away + WEAK * misses;
  const isSolid = past !== undefined && past.days >= SOLID_DAYS && misses <= SOLID_MISSES;
  return 0.5 + 2 * away * (isSolid ? away : 1) + WEAK * misses;
}

/** What goes worst first, then the rest by how much it needs practice. */
export function weakestFirst(candidates: readonly Candidate[], now: number): Candidate[] {
  const weakness = ({ past }: Candidate) => {
    const misses = missesOf(past);
    return misses > WEAK_MISSES ? misses : 0;
  };
  return candidates.toSorted((a, b) => weakness(b) - weakness(a) || need(b, now) - need(a, now));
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
    // A session goes through as many kinds of skill as it can, and to review is another thing.
    const alike = done.filter(
      (block) => block.module === each.module && (block === last || block.passed === each.passed),
    );
    value *= SEEN ** alike.length;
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

/** What is needed most. The player chooses the rest. */
export const FIXED_GOALS = 2;

/**
 * The fixed goals of a day: what goes badly, of different skills, and then what comes next.
 * The same all day long if `now` is its start.
 */
export function dailyGoals(candidates: readonly Candidate[], now: number): Candidate[] {
  const goals: Candidate[] = [];
  for (const each of weakestFirst(candidates, now)) {
    if (goals.length === FIXED_GOALS || missesOf(each.past) <= WEAK_MISSES) break;
    if (!goals.some(({ module }) => module === each.module)) goals.push(each);
  }
  while (goals.length < FIXED_GOALS) {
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
/** Even the shortest session has this many exercises. */
const FEWEST_BLOCKS = 3;
/** With less time than this, the player chooses everything. */
const LONG_SESSION = 15;

/** A session does not start another exercise for less than this. */
export const SHORTEST_BLOCK = MINUTE / 2;

const usualBlock = (minutes: number | null) =>
  minutes === null ? LONGEST_BLOCK : Math.min(LONGEST_BLOCK, (minutes * MINUTE) / FEWEST_BLOCKS);

/**
 * How long to stay on an exercise. Without `minutes` the session has no end.
 * `pending` are the ones that were chosen and not played yet, this one too: all of them fit.
 */
export function blockLength(minutes: number | null, played: number, pending = 0): number {
  if (minutes === null) return LONGEST_BLOCK;
  const left = minutes * MINUTE - played;
  if (pending === 0) return Math.min(usualBlock(minutes), left);
  return Math.max(SHORTEST_BLOCK, Math.min(usualBlock(minutes), left / pending));
}

/** Whether there is time for what is needed most, besides what the player feels like. */
export const hasFixed = (minutes: number | null) => minutes === null || minutes >= LONG_SESSION;

/** How many exercises fit in a session. */
export const roomFor = (minutes: number | null) =>
  minutes === null
    ? Number.POSITIVE_INFINITY
    : Math.floor((minutes * MINUTE) / usualBlock(minutes));

/** One of each in turns, starting with what is fixed. */
export function inTurns<T>(fixed: readonly T[], chosen: readonly T[]): T[] {
  const length = Math.max(fixed.length, chosen.length);
  return Array.from({ length }, (_, i) => [fixed.slice(i, i + 1), chosen.slice(i, i + 1)]).flat(2);
}

/** Goes through a list that was chosen, and then again by what needs it most. */
export function nextChosen(
  list: readonly Candidate[],
  visited: ReadonlySet<string>,
  done: readonly Block[],
  now: number,
): Candidate | undefined {
  return list.find(({ id }) => !visited.has(id)) ?? chooseNext(list, done, now);
}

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
