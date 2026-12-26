/** What sounds at a moment. `midi` has decimals, and is null without a pitch. */
export interface CurveMoment {
  readonly at: number;
  readonly midi: number | null;
  /** Loudest sample since the moment before, from 0 to 1. */
  readonly level: number;
}

export type Technique = "hammer" | "pull" | "slide" | "bend" | "vibrato";

export interface TechniqueEvent {
  readonly technique: Technique;
  /** When the pitch starts to change, in seconds. */
  readonly at: number;
  /** Pitches before and after. A bend tells the highest it got. */
  readonly from: number;
  readonly to: number;
}

export interface TechniqueOptions {
  /** Quieter sounds are ignored. */
  readonly gate: number;
  /**
   * The computer removes the noise. A note then fades at once, so the finger
   * on the string sounds much louder than what was left of it.
   */
  readonly suppressed: boolean;
}

/** Closer moments than this belong to the same held pitch, in semitones. */
const SMOOTH = 0.3;
/** A held pitch lasts at least this long, in seconds. */
const HELD = 0.048;
/** On the way from one fret to the other, a slide holds each one less. */
const PASSING = 0.15;
/** Fewer semitones are not another fret, and more are out of reach. */
const NEAREST = 0.8;
const FARTHEST = 5.5;
/** A pluck stops the string for longer than a finger of the left hand. */
const LEGATO_GAP = 0.062;
const SLIDE_GAP = 0.13;
/** Without a pluck, the new note is at most this many times louder. */
const LEGATO_RISE = 1.7;
const SUPPRESSED_RISE = 9;
/**
 * To pluck, the finger first rests on the string and stops it for an instant.
 * Without a pluck, this much of the sound is left at the quietest moment.
 */
const LEGATO_KEEPS = 0.38;
/** Where to look for that moment, around the change, in seconds. */
const STOP_BEFORE = 0.03;
const STOP_AFTER = 0.08;
const KEEPS_PERIODS = 0.6;
/** A slide does not let the string go quiet. */
const SLIDE_KEEPS = 0.85;
/** The same, when the frets in between were heard. */
const PASSES_KEEP = 0.6;
/** Up another fret in less time than this, it was a finger and not a bend. */
const BEND_FASTEST = 0.05;
/** A bend goes up this many semitones, for this long. */
const BEND_RISE = 0.25;
const BEND_LONGEST_RISE = 3;
const BEND_HOLD = 0.06;
/** A vibrato swings at least this many semitones, this many times, this fast. */
const SWINGS = 4;
interface Swing {
  readonly swing: number;
  readonly slowest: number;
  readonly fastest: number;
  /** Half of the time that is averaged, in seconds. */
  readonly smooth: number;
}
const WIDE: Swing = { swing: 0.13, slowest: 0.4, fastest: 0.04, smooth: 0 };
/** That of a bass is often this narrow: it has to be a regular one. */
const NARROW: Swing = { swing: 0.05, slowest: 0.3, fastest: 0.06, smooth: 0.01 };
/** The string that is let go loses its pitch, in seconds. */
const RELEASE = 0.03;
/** What is left of a note wobbles: a bend sounds at least this loud next to it. */
const BEND_LEVEL = 0.12;
/** The pluck itself starts out of tune, in seconds. */
const PLUCK = 0.09;
/** Long enough to hear the lowest note at its loudest. */
const LOUDNESS = 0.03;

interface Held {
  readonly first: number;
  readonly last: number;
  readonly from: number;
  readonly to: number;
  readonly pitch: number;
}

const median = (values: readonly number[]) =>
  values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

/** Parts where the pitch does not jump. */
function heldPitches(curve: readonly CurveMoment[]): Held[] {
  const held: Held[] = [];
  let first = 0;
  while (first < curve.length) {
    let last = first;
    let pitch = curve[first]?.midi ?? null;
    if (pitch === null) {
      first++;
      continue;
    }
    const pitches = [pitch];
    for (let next = curve[last + 1]; next && next.midi !== null; next = curve[last + 1]) {
      if (Math.abs(next.midi - pitch) >= SMOOTH) break;
      pitch = next.midi;
      pitches.push(pitch);
      last++;
    }
    const from = curve[first]?.at ?? 0;
    const to = curve[last]?.at ?? 0;
    if (to - from >= HELD) held.push({ first, last, from, to, pitch: median(pitches) });
    first = last + 1;
  }
  return held;
}

/**
 * Finds what the left hand does after a pluck: another note without plucking
 * again, or the same one with its pitch moved. Tapping sounds like a hammer-on.
 */
export function findTechniques(
  curve: readonly CurveMoment[],
  { gate, suppressed }: TechniqueOptions,
): TechniqueEvent[] {
  const loudest = (from: number, to: number) => {
    let level = 0;
    for (const moment of curve) {
      if (moment.at > to) break;
      if (moment.at >= from) level = Math.max(level, moment.level);
    }
    return level;
  };
  const events: TechniqueEvent[] = [];
  const held = heldPitches(curve);
  for (const [i, part] of held.entries()) {
    const sound = curve.slice(part.first, part.last + 1);
    const bend =
      findVibrato(sound, gate, WIDE) ?? findVibrato(sound, gate, NARROW) ?? findBend(sound, gate);
    if (bend) events.push(bend);

    const before = held[i - 1];
    if (!before || part.from - before.to > SLIDE_GAP) continue;
    // A short one in between is a fret that a slide goes through.
    const start = held[i - 2];
    const passes =
      start !== undefined &&
      before.to - before.from < PASSING &&
      before.from - start.to <= SLIDE_GAP &&
      Math.abs(before.pitch - start.pitch) > SMOOTH &&
      Math.abs(part.pitch - before.pitch) > SMOOTH &&
      Math.sign(before.pitch - start.pitch) === Math.sign(part.pitch - before.pitch);
    const origin = passes ? start : before;
    const distance = part.pitch - origin.pitch;
    if (Math.abs(distance) < NEAREST || Math.abs(distance) > FARTHEST) continue;
    if (origin.to - origin.from < 1.5 * HELD) continue;

    const quiet = loudest(origin.to - 2 * LOUDNESS, origin.to - LOUDNESS / 2);
    const loud = loudest(origin.to - LOUDNESS / 2, part.from + LOUDNESS);
    if (quiet < gate / 3 || loud < gate / 2) continue;
    const rise = suppressed ? SUPPRESSED_RISE : passes ? 2 * LEGATO_RISE : LEGATO_RISE;
    if (loud > quiet * rise) continue;
    const gap = part.from - origin.to;
    let lowest = loud;
    for (let at = origin.to; at <= part.from; at += LOUDNESS / 4) {
      lowest = Math.min(lowest, loudest(at - LOUDNESS, at));
    }
    if (keeps(curve, origin, part) < LEGATO_KEEPS) continue;
    const event = { at: origin.to, from: origin.pitch, to: part.pitch };
    const between = curve
      .slice(origin.last + 1, part.first)
      .filter(
        ({ midi }) =>
          midi !== null &&
          midi > Math.min(origin.pitch, part.pitch) + SMOOTH &&
          midi < Math.max(origin.pitch, part.pitch) - SMOOTH,
      ).length;
    if ((passes || gap > LEGATO_GAP) && lowest >= (passes ? PASSES_KEEP : SLIDE_KEEPS) * quiet) {
      // It replaces the first half, which looked like a hammer-on.
      if (passes && events.at(-1)?.at === start.to) events.pop();
      if (passes || suppressed || between > 1) events.push({ technique: "slide", ...event });
    } else if (gap <= LEGATO_GAP) {
      events.push({ technique: distance > 0 ? "hammer" : "pull", ...event });
    }
  }
  return events;
}

/** How much sound is left between two notes, from 0 to 1. */
function keeps(curve: readonly CurveMoment[], before: Held, after: Held): number {
  const step = (before.to - before.from) / (before.last - before.first) || 1;
  // The loudest part of the wave comes twice in each period.
  const period = 1 / (440 * 2 ** ((Math.min(before.pitch, after.pitch) - 69) / 12));
  const size = Math.max(2, Math.ceil((KEEPS_PERIODS * period) / step));
  const levels: number[] = [];
  const start = Math.round(before.last - (2 * STOP_AFTER) / step);
  const end = Math.round(before.last + STOP_AFTER / step);
  for (let i = Math.max(before.first, start); i <= Math.min(end, after.last); i++) {
    const near = curve.slice(i, i + size).map(({ level }) => level);
    levels.push(Math.max(...near));
  }
  const usual = Math.max(1, levels.length - Math.round((STOP_BEFORE + STOP_AFTER) / step));
  return Math.min(...levels.slice(usual)) / (median(levels.slice(0, usual)) || 1);
}

/** The pitch around a moment. */
function average(part: readonly CurveMoment[], index: number, reach: number): number | null {
  const center = part[index];
  if (!center || center.midi === null) return null;
  let sum = center.midi;
  let count = 1;
  for (const way of [-1, 1]) {
    for (let i = index + way; ; i += way) {
      const next = part[i];
      if (!next || Math.abs(next.at - center.at) > reach) break;
      if (next.midi === null) continue;
      sum += next.midi;
      count++;
    }
  }
  return sum / count;
}

/** The pitch goes up and down again and again. */
function findVibrato(
  part: readonly CurveMoment[],
  gate: number,
  { swing, slowest, fastest, smooth }: Swing,
): TechniqueEvent | null {
  const end = (part.at(-1)?.at ?? 0) - (smooth > 0 ? RELEASE : 0);
  const start = part[0]?.at ?? 0;
  const loudest = Math.max(...part.map(({ level }) => level));
  const turns: { at: number; midi: number }[] = [];
  let edge: { at: number; midi: number } | null = null;
  let way = 0;
  for (const [i, { at, level }] of part.entries()) {
    if (at - start < PLUCK || at > end) continue;
    if (level < Math.max(gate / 2, BEND_LEVEL * loudest)) continue;
    const midi = average(part, i, smooth);
    if (midi === null) continue;
    edge ??= { at, midi };
    if (way === 0 ? Math.abs(midi - edge.midi) >= swing : (edge.midi - midi) * way >= swing) {
      way = Math.sign(midi - edge.midi);
      turns.push(edge);
      edge = { at, midi };
    } else if (way !== 0 && (midi - edge.midi) * way > 0) edge = { at, midi };
  }
  if (edge && smooth > 0) turns.push(edge);
  let run = 1;
  for (const [i, { at }] of turns.entries()) {
    const wait = at - (turns[i - 1]?.at ?? Number.NEGATIVE_INFINITY);
    run = wait >= fastest && wait <= slowest ? run + 1 : 1;
    if (run < SWINGS) continue;
    const swings = turns.slice(i - SWINGS + 1, i + 1).map(({ midi }) => midi);
    const first = turns[i - SWINGS + 1]?.at ?? at;
    return {
      technique: "vibrato",
      at: first,
      from: Math.min(...swings),
      to: Math.max(...swings),
    };
  }
  return null;
}

/** The same string, pulled aside while it sounds. */
function findBend(part: readonly CurveMoment[], gate: number): TechniqueEvent | null {
  const start = part[0]?.at ?? 0;
  const loudest = Math.max(...part.map(({ level }) => level));
  let lowest: { at: number; midi: number } | null = null;
  let best: TechniqueEvent | null = null;
  for (const [i, { at, midi, level }] of part.entries()) {
    if (midi === null || at - start < PLUCK) continue;
    if (!lowest || midi < lowest.midi) lowest = { at, midi };
    let held = midi;
    let loud = level;
    for (let j = i; (part[j]?.at ?? Number.POSITIVE_INFINITY) <= at + BEND_HOLD; j++) {
      held = Math.min(held, part[j]?.midi ?? held);
      loud = Math.max(loud, part[j]?.level ?? 0);
    }
    if (at + BEND_HOLD > (part.at(-1)?.at ?? 0)) break;
    const rise = held - lowest.midi;
    if (rise < BEND_RISE || rise > BEND_LONGEST_RISE || loud < gate / 2) continue;
    if (loud < BEND_LEVEL * loudest) continue;
    if (!best || held > best.to) {
      best = { technique: "bend", at: lowest.at, from: lowest.midi, to: held };
    }
  }
  if (best && best.to - best.from >= NEAREST) {
    const { from, to } = best;
    const start = part.findLast(
      ({ at, midi }) => at >= best.at && midi !== null && midi < from + 0.2 * (to - from),
    );
    const end = part.find(
      ({ at, midi }) => at > (start?.at ?? 0) && midi !== null && midi > from + 0.8 * (to - from),
    );
    if (start && end && end.at - start.at < BEND_FASTEST) return { ...best, technique: "hammer" };
  }
  return best;
}
