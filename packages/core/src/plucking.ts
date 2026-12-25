/** Right hand: 1 is the index and 2 the middle finger. */
export type PluckFinger = 1 | 2;

/** What there is to weigh when choosing the finger of a note. */
export const HABITS = [
  /** The same finger again, with little time to come back. */
  "again",
  /** The same finger again, even with time. */
  "strict",
  /** Another finger going down to the next string, instead of the one that rests there. */
  "rake",
  /** The index on a higher string than the middle finger. */
  "crossed",
  /** The fingers lose their place in the pulse. */
  "order",
  /** A finger out of its place in the bar. */
  "place",
  /** From here on, each finger takes the place of the other. */
  "turn",
  /** Each finger to begin with, and on the beat. */
  "index",
  "middle",
] as const;
export type Habit = (typeof HABITS)[number];
/** How much each thing matters to a player: 1 is the usual. */
export type Habits = Partial<Readonly<Record<Habit, number>>>;

const USUAL: Readonly<Record<Habit, number>> = {
  again: 1.3,
  strict: 0.2,
  rake: 1.1,
  crossed: 0.15,
  order: 1,
  place: 0.45,
  turn: 1.2,
  index: 0.1,
  middle: 1.2,
};

/** A moment when a string sounds. */
export interface Stroke {
  /** In seconds, as fast as it will be played. */
  readonly at: number;
  /** In beats, from the beginning. */
  readonly beat: number;
  /** In beats, from the start of its bar. */
  readonly inBar: number;
  readonly string: number;
  /** False when the left hand makes it sound, or it goes with others: it only takes its time. */
  readonly plucked: boolean;
  /** Finger that the player chose. */
  readonly right?: PluckFinger | undefined;
}

export interface PluckOptions {
  /** Going down to the next string, the finger that rests on it plays it too. */
  readonly rakes: boolean;
  readonly habits?: Habits | undefined;
}

/** How long it takes to come back to the first note. */
export interface Lap {
  readonly seconds: number;
  readonly beats: number;
}

const FINGERS: readonly PluckFinger[] = [1, 2];
/** Repeating a finger is a problem from here on, in seconds. */
const HURRY = 0.25;
/** With this time, the hand starts anew. */
const BREATH = 1;
/** How far it looks for the pulse, in beats. */
const AROUND = 4;
/** Times that a value has to come to be the pulse. */
const ENOUGH = 3;
/** In a shuffle the beat has three places, and a long note does not ask for the same finger. */
const SHUFFLE = 0.2;
const NEAR = 0.04;

type Costs = Float64Array;
const PLACE = Object.fromEntries(HABITS.map((habit, i) => [habit, i])) as Record<Habit, number>;

/** Steps of the pulse in some beats, or null when they do not fit in it. */
function stepsIn(beats: number, unit: number): number | null {
  const steps = Math.round(beats / unit);
  return Math.abs(beats / unit - steps) < NEAR ? steps : null;
}

interface Pulse {
  readonly unit: number;
  /** From 0 to 1, how clear it is. */
  readonly clear: number;
}

/** The quickest value around, counting what the left hand plays: the hand keeps going in it. */
function pulseFinder(strokes: readonly Stroke[]) {
  const beats = [...new Set(strokes.map(({ beat }) => Math.round(beat * 96) / 96))];
  const gaps = beats
    .slice(1)
    .map((beat, i) => ({ from: beats[i] ?? 0, gap: beat - (beats[i] ?? 0) }));
  let first = 0;
  return (from: number, to: number): Pulse => {
    // The notes come in order, so what was left behind does not come back.
    while ((gaps[first]?.from ?? Number.POSITIVE_INFINITY) < from - AROUND) first++;
    let unit = Number.POSITIVE_INFINITY;
    let count = 0;
    for (let i = first; i < gaps.length; i++) {
      const each = gaps[i];
      if (!each || each.from > to + AROUND) break;
      if (each.gap < unit - 0.01) {
        unit = each.gap;
        count = 0;
      }
      if (Math.abs(each.gap - unit) < 0.01) count++;
    }
    return { unit, clear: Math.min(1, count / ENOUGH) };
  };
}

interface Way {
  readonly finger: PluckFinger;
  /** The finger that goes on the beat. */
  readonly lead: PluckFinger;
  readonly cost: number;
  readonly costs: Costs;
  readonly before: Way | null;
}

export interface Plucking {
  /** A finger for each stroke. Null when it is not plucked. */
  readonly fingers: readonly (PluckFinger | null)[];
  /** How much there was of each thing, without the habits. */
  readonly costs: Costs;
}

/**
 * The most comfortable fingers for a whole passage. There is no rule for a note alone:
 * the time there is, the string, what the left hand plays, the place in the pulse and
 * what comes next are weighed together.
 */
export function pluck(
  strokes: readonly Stroke[],
  lap: Lap | null,
  { rakes, habits = {} }: PluckOptions,
): Plucking {
  // Played three times, the one in the middle knows where it comes from and where it goes.
  const laps = lap ? 3 : 1;
  const all = Array.from({ length: laps }, (_, i) =>
    strokes.map((stroke) => ({
      ...stroke,
      at: stroke.at + i * (lap?.seconds ?? 0),
      beat: stroke.beat + i * (lap?.beats ?? 0),
    })),
  ).flat();
  const weights = HABITS.map((habit) => habits[habit] ?? 1);
  const pulseAt = pulseFinder(all);
  let ways: Way[] = [];
  let before: Stroke | undefined;
  let earlier: Stroke | undefined;
  const start = strokes.findIndex(({ plucked }) => plucked);
  for (const [i, now] of all.entries()) {
    if (!now.plucked) continue;
    const isStart = i % strokes.length === start;
    const last = before;
    const pulse = pulseAt(last?.beat ?? now.beat, now.beat);
    const gap = last ? Math.max(0.01, now.at - last.at) : BREATH;
    const rush = Math.min(3, HURRY / gap);
    const calm = gap >= BREATH ? 0.25 : 1;
    const steps = last ? stepsIn(now.beat - last.beat, pulse.unit) : null;
    const slot = stepsIn(now.inBar, pulse.unit);
    const inThrees = (stepsIn(1, pulse.unit) ?? 0) % 3 === 0 && pulse.unit < 0.9;
    const isBeat = stepsIn(now.inBar, 1) !== null;
    const up = last ? now.string - last.string : 0;
    const next: Way[] = [];
    for (const finger of FINGERS) {
      if (now.right && now.right !== finger) continue;
      for (const lead of FINGERS) {
        /** The best one after each finger: the last two say where the hand is. */
        const best = new Map<PluckFinger | null, Way>();
        for (const way of ways.length > 0 ? ways : [null]) {
          const costs: Costs = way ? way.costs.slice() : new Float64Array(HABITS.length);
          let cost = way?.cost ?? 0;
          const add = (habit: Habit, amount: number) => {
            const value = amount * USUAL[habit];
            costs[PLACE[habit]] = (costs[PLACE[habit]] ?? 0) + value;
            cost += value * (weights[PLACE[habit]] ?? 1);
          };
          if (way) {
            const isSame = way.finger === finger;
            const isRake = rakes && up === -1;
            if (isRake) {
              // Between two strings, each finger stays on its own.
              const isBack = earlier?.string === now.string && way.before?.finger === finger;
              if (!isSame && !isBack) add("rake", rush);
            } else if (isSame) {
              add("again", Math.min(6, rush ** 3));
              add("strict", 1);
            }
            if (!isSame && (up > 0 ? finger === 1 : up < 0 && finger === 2)) add("crossed", rush);
            if (steps !== null && !(isRake && isSame) && isSame !== (steps % 2 === 0)) {
              add("order", pulse.clear * calm * (inThrees && !isSame ? SHUFFLE : 1));
            }
            if (way.lead !== lead) add("turn", calm);
          }
          if (isStart) add(finger === 1 ? "index" : "middle", 1);
          if (!way || way.lead !== lead) add(lead === 1 ? "index" : "middle", 1);
          if (slot !== null && !inThrees && (slot % 2 === 0) !== (finger === lead)) {
            add("place", (isBeat ? 1 : 0.5) * pulse.clear);
          }
          const from = way?.finger ?? null;
          const rival = best.get(from);
          if (!rival || cost < rival.cost - 1e-9) {
            best.set(from, { finger, lead, cost, costs, before: way });
          }
        }
        next.push(...best.values());
      }
    }
    ways = next;
    earlier = last;
    before = now;
  }
  const [best] = ways.toSorted((a, b) => a.cost - b.cost);
  const found: PluckFinger[] = [];
  for (let way: Way | null = best ?? null; way; way = way.before) found.push(way.finger);
  found.reverse();
  const count = found.length / laps;
  let i = laps === 3 ? count : 0;
  return {
    fingers: strokes.map(({ plucked }) => (plucked ? (found[i++] ?? null) : null)),
    costs: best?.costs ?? new Float64Array(HABITS.length),
  };
}

/** How fast a habit changes with a correction, and how far it can go. */
const LEARNS = 0.35;
const LEAST = 0.2;
const MOST = 5;
const TRIES = 3;

/**
 * What a correction says about the player: what they accept matters less from now on,
 * and what they avoid matters more. `chosen` is what they want, and the finger that
 * the app had proposed is worked out again without it.
 */
export function learnHabits(
  habits: Habits,
  strokes: readonly Stroke[],
  chosen: ReadonlyMap<number, PluckFinger>,
  options: Omit<PluckOptions, "habits">,
): Habits {
  let now = habits;
  const wanted = strokes.map((stroke, i) => ({ ...stroke, right: chosen.get(i) ?? stroke.right }));
  for (let i = 0; i < TRIES; i++) {
    const proposed = pluck(strokes, null, { ...options, habits: now });
    if ([...chosen].every(([at, finger]) => proposed.fingers[at] === finger)) break;
    const liked = pluck(wanted, null, { ...options, habits: now });
    const less = proposed.costs.map((cost, habit) => cost - (liked.costs[habit] ?? 0));
    const most = Math.max(...less.map(Math.abs));
    if (most === 0) break;
    const last = now;
    now = Object.fromEntries(
      HABITS.map((habit, at) => {
        const next = (last[habit] ?? 1) * Math.exp((LEARNS * (less[at] ?? 0)) / most);
        return [habit, Math.min(MOST, Math.max(LEAST, next))];
      }),
    );
  }
  return now;
}
