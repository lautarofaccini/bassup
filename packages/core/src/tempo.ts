import type { Step } from "./exercise.ts";
import { type PitchClass, pitchClassOf } from "./notation.ts";

export interface TempoNote {
  /** Moment of the beat, in seconds. */
  readonly at: number;
  readonly pitchClass: PitchClass;
}

export interface PlayedNote {
  readonly attack: number;
  readonly midi: number;
}

export interface TempoResult {
  readonly notes: readonly {
    readonly right: boolean;
    /** Late is positive. Null when it was not played, or was another note. */
    readonly lateMs: number | null;
    /** Close enough to the pulse. */
    readonly onTime: boolean;
  }[];
  readonly right: number;
  /** Notes close enough to the pulse. */
  readonly steady: number;
  /** Notes nobody asked for. */
  readonly extra: number;
  /** Usual distance to the player's own pulse. */
  readonly spreadMs: number;
  /** How much the player gained or lost from start to end: late is positive. */
  readonly driftMs: number;
  /** Delay of the equipment and the player together, in seconds. */
  readonly offset: number;
  /** Good enough to go on. */
  readonly clean: boolean;
  readonly perfect: boolean;
}

/** The delay of a run lies between these, in seconds. */
const EARLIEST = -0.12;
const LATEST = 0.4;
/** How far from the pulse a note is still in time, as a part of its length. */
const TOLERANCE = 0.25;
const TIGHTEST = 0.05;
const LOOSEST = 0.15;
/** Mistakes that a good run may have, out of its notes. */
const MISTAKES = 0.25;
/** The right note again this soon is the same one that rings, as a part of its length. */
const RINGS = 0.6;

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/**
 * Compares a run with the metronome. Sound takes a while to get here and nobody
 * knows how long exactly, so the pulse is measured against the usual delay of
 * the run: what counts is keeping it steady.
 */
export function judgeTempo(
  asked: readonly TempoNote[],
  played: readonly PlayedNote[],
  spacing: number,
): TempoResult {
  const near = spacing / 2;
  const pair = (offset: number, free = new Set(played)) =>
    asked.map(({ at, pitchClass }) => {
      const beat = at + offset;
      const options = [...free].filter(({ attack }) => Math.abs(attack - beat) < near);
      const distance = (note: PlayedNote) => Math.abs(note.attack - beat);
      const [best] = options
        .filter(({ midi }) => pitchClassOf(midi) === pitchClass)
        .toSorted((a, b) => distance(a) - distance(b));
      if (best) free.delete(best);
      return best ? best.attack - at : null;
    });
  const found = (late: readonly (number | null)[]) => late.filter((each) => each !== null);
  const misfit = (late: readonly (number | null)[], offset: number) =>
    found(late).reduce((sum, each) => sum + Math.abs(each - offset), 0) +
    (late.length - found(late).length) * near;

  let offset = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let candidate = EARLIEST; candidate <= LATEST; candidate += 0.02) {
    const cost = misfit(pair(candidate), candidate);
    if (cost >= least) continue;
    least = cost;
    offset = candidate;
  }
  offset = Math.min(LATEST, Math.max(EARLIEST, median(found(pair(offset)))));
  const unused = new Set(played);
  const late = pair(offset, unused).map((each) => (each === null ? null : each - offset));
  const heard = found(late);
  const tolerance = Math.min(LOOSEST, Math.max(TIGHTEST, TOLERANCE * spacing));
  const from = (asked[0]?.at ?? 0) + offset - near;
  const to = (asked.at(-1)?.at ?? 0) + offset + near;
  const rings = ({ attack, midi }: PlayedNote) =>
    asked.some(({ at, pitchClass }, i) => {
      const since = attack - (at + offset + (late[i] ?? Number.POSITIVE_INFINITY));
      return pitchClassOf(midi) === pitchClass && Math.abs(since) < RINGS * spacing;
    });
  const extra = [...unused].filter(
    (note) => note.attack > from && note.attack < to && !rings(note),
  ).length;
  const steady = late.filter((each) => each !== null && Math.abs(each) <= tolerance).length;
  const mistakes = asked.length - steady + extra;
  const third = Math.max(1, Math.floor(heard.length / 3));
  return {
    notes: late.map((each) => ({
      right: each !== null,
      lateMs: each === null ? null : Math.round(1000 * each),
      onTime: each !== null && Math.abs(each) <= tolerance,
    })),
    right: heard.length,
    steady,
    extra,
    spreadMs: Math.round(1000 * median(heard.map(Math.abs))),
    driftMs: Math.round(1000 * (median(heard.slice(-third)) - median(heard.slice(0, third)))),
    offset,
    clean: asked.length > 0 && mistakes <= MISTAKES * asked.length,
    perfect: asked.length > 0 && mistakes === 0,
  };
}

/** What was played instead of each note that is missing. Null when there was nothing. */
export function playedInstead(
  asked: readonly TempoNote[],
  played: readonly PlayedNote[],
  { notes, offset }: TempoResult,
  spacing: number,
): (number | null)[] {
  const isAsked = (note: PlayedNote) =>
    asked.some(
      ({ at, pitchClass }, i) =>
        notes[i]?.right &&
        pitchClassOf(note.midi) === pitchClass &&
        Math.abs(note.attack - at - offset) < spacing / 2,
    );
  const others = played.filter((note) => !isAsked(note));
  return asked.map(({ at }, i) => {
    if (notes[i]?.right) return null;
    const away = (note: PlayedNote) => Math.abs(note.attack - at - offset);
    const [nearest] = others
      .filter((note) => away(note) < spacing / 2)
      .toSorted((a, b) => away(a) - away(b));
    return nearest?.midi ?? null;
  });
}

/** How far from what is asked it has to be to say that the pace was another one. */
const [SLOWER, FASTER] = [1.6, 0.62];

/**
 * How many notes went in each beat, when they were not those that were asked: who plays one
 * for each click where two go hears why nothing matched. Null when the pace was right.
 */
export function paceOf(
  played: readonly PlayedNote[],
  spacing: number,
  notesPerBeat: number,
): number | null {
  if (played.length < 3) return null;
  const gaps = played.slice(1).map(({ attack }, i) => attack - (played[i]?.attack ?? attack));
  const times = median(gaps) / spacing;
  if (times > FASTER && times < SLOWER) return null;
  const pace = Math.round(notesPerBeat / times);
  return pace >= 1 && pace !== notesPerBeat ? pace : null;
}

export interface TempoLevel {
  readonly bpm: number;
  /** Clean runs to go faster; negative, failed ones in a row. */
  readonly streak: number;
}

export const SLOWEST_BPM = 20;
export const FASTEST_BPM = 300;
const STEP_BPM = 5;
const inSteps = (bpm: number) =>
  Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, STEP_BPM * Math.round(bpm / STEP_BPM)));

/** Who starts goes slowly. Who already plays gets bored: the tempo looks for the limit. */
export interface Pace {
  /** Clean runs that speed it up, and failed ones in a row that slow it down. */
  readonly clean: number;
  readonly failed: number;
  /** How much faster, as a part of the tempo. The least is a step. */
  readonly jump: number;
  /** A run without any mistake is enough. */
  readonly skips: boolean;
  /** Of the tempo of the exercise, the first time. */
  readonly start: number;
}
export const CALM: Pace = { clean: 3, failed: 5, jump: 0, skips: false, start: 1 };
export const QUICK: Pace = { clean: 2, failed: 3, jump: 0.15, skips: true, start: 1.35 };

/** A failed run only takes back a clean one, and it slows down after many in a row. */
export function nextTempo(
  { bpm, streak }: TempoLevel,
  { clean, perfect = false }: { readonly clean: boolean; readonly perfect?: boolean },
  pace: Pace = CALM,
): TempoLevel {
  if (clean) {
    const now = Math.max(0, streak) + 1;
    if (now < pace.clean && !(perfect && pace.skips)) return { bpm, streak: now };
    return { bpm: inSteps(bpm + Math.max(STEP_BPM, pace.jump * bpm)), streak: 0 };
  }
  const now = streak - 1;
  return now > -pace.failed ? { bpm, streak: now } : { bpm: inSteps(bpm - STEP_BPM), streak: 0 };
}

/** Where to continue after the runs of other days, oldest first. */
export function tempoAfter(
  bpm: number,
  runs: readonly { readonly bpm: number; readonly clean: boolean }[],
  pace: Pace = CALM,
): TempoLevel {
  return runs.reduce<TempoLevel>(
    (level, run) =>
      nextTempo(run.bpm === level.bpm ? level : { bpm: run.bpm, streak: 0 }, run, pace),
    { bpm: runs.length > 0 ? bpm : inSteps(bpm * pace.start), streak: 0 },
  );
}

/** The series of an exercise, each one once. */
export function seriesOf(steps: readonly Step[]): Step[][] {
  const all: Step[][] = [];
  for (const step of steps) {
    if (!step.guided) continue;
    if (step.first) all.push([]);
    all.at(-1)?.push(step);
  }
  return all;
}

/** Every place of a series, with the number of its note or null for a rest. */
export function gridOf(series: readonly Step[], slotsPerBar: number): (number | null)[] {
  const slots = series.map(({ slot }, i) => slot ?? i);
  const used = (slots.at(-1) ?? -1) + 1;
  const hasRests = series.some(({ slot }) => slot !== null);
  const length = hasRests ? Math.ceil(used / slotsPerBar) * slotsPerBar : used;
  return Array.from({ length }, (_, slot) => {
    const note = slots.indexOf(slot);
    return note < 0 ? null : note;
  });
}
