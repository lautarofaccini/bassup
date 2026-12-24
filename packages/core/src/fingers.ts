import type { Step } from "./exercise.ts";
import type { PlacedNote, SongBar } from "./song.ts";

/** Left hand: 1 is the index and 4 the little finger. */
export type Finger = 1 | 2 | 3 | 4;
/** Right hand: 1 is the index and 2 the middle finger. */
export type PluckFinger = 1 | 2;

/** What each hand does with a note. Null when it does nothing, or nobody can tell. */
export interface Fingering {
  /** 0 for an open string. */
  readonly left: Finger | 0 | null;
  readonly right: PluckFinger | null;
}

export interface FingerOptions {
  /** Going down to the next string, the finger that rests on it plays it too. */
  readonly rakes: boolean;
}

/** A note as the hands see it. */
export interface HandNote {
  /** In seconds, as fast as it will be played. */
  readonly at: number;
  readonly string: number;
  /** Null for a muted hit. */
  readonly fret: number | null;
  readonly how?: PlacedNote["how"];
  /** Fingers that the player chose. */
  readonly left?: Finger | undefined;
  readonly right?: PluckFinger | undefined;
}

const PLUCK: readonly PluckFinger[] = [1, 2];
const FINGERS: readonly Finger[] = [1, 2, 3, 4];
/** With this time between two notes the hand is in a hurry, in seconds. */
const HURRY = 0.25;
const TOGETHER = 0.02;
/** Notes that the left hand makes sound. */
const LEGATO: ReadonlySet<string | undefined> = new Set(["hammer", "pull", "slide", "tap"]);

const hurry = (seconds: number) => Math.min(2, HURRY / Math.max(0.01, seconds));

/** How uncomfortable it is to pluck a note after another. */
function pluckCost(
  from: HandNote,
  to: HandNote,
  [a, b]: readonly [PluckFinger, PluckFinger],
  seconds: number,
  { rakes }: FingerOptions,
): number {
  const rush = hurry(seconds);
  const up = to.string - from.string;
  const again = 6 * rush;
  // The index reaches the low strings, and the middle finger the high ones.
  const crossed = 0.6 * rush;
  if (up === 0) return a === b ? again : 0;
  if (up > 0) return a === b ? again : a === 2 ? crossed : 0;
  if (up === -1 && rakes) return a === b ? 0 : 2 * rush + (a === 1 ? crossed : 0);
  return a === b ? again : a === 1 ? crossed : 0;
}

interface Way {
  readonly fingers: readonly PluckFinger[];
  readonly cost: number;
}

/** The best way through a bar for each first and last finger. */
function waysOf(notes: readonly HandNote[], options: FingerOptions): Way[] {
  const allowed = ({ right }: HandNote, finger: PluckFinger) => !right || right === finger;
  const [first] = notes;
  if (!first) return [];
  return PLUCK.filter((finger) => allowed(first, finger)).flatMap((start) => {
    let ways: Way[] = [{ fingers: [start], cost: 0 }];
    for (const [i, note] of notes.entries()) {
      const before = notes[i - 1];
      if (!before) continue;
      ways = PLUCK.filter((finger) => allowed(note, finger)).flatMap((finger) => {
        const ends = ways.map(({ fingers, cost }) => ({
          fingers: [...fingers, finger],
          cost:
            cost +
            pluckCost(before, note, [fingers.at(-1) ?? 1, finger], note.at - before.at, options),
        }));
        return ends.toSorted((a, b) => a.cost - b.cost).slice(0, 1);
      });
    }
    return ways;
  });
}

const round = (value: number) => Math.round(value * 100);

/**
 * Fingers of the right hand. The same bar is always played with the same ones,
 * so a riff does not turn around the next time.
 */
function pluckBars(
  bars: readonly (readonly HandNote[])[],
  loops: boolean,
  options: FingerOptions,
): PluckFinger[][] {
  const filled = bars.map((notes, bar) => ({ notes, bar })).filter(({ notes }) => notes.length > 0);
  const keyOf = (notes: readonly HandNote[]) =>
    notes
      .map(({ at, string, right }) => `${round(at - (notes[0]?.at ?? 0))}/${string}/${right ?? ""}`)
      .join(" ");
  const kinds = new Map<string, Way[]>();
  for (const { notes } of filled) {
    const key = keyOf(notes);
    if (!kinds.has(key)) kinds.set(key, waysOf(notes, options));
  }
  const all = filled.map(({ notes, bar }) => ({ notes, bar, key: keyOf(notes) }));
  /** After the last bar it may start over, as soon as another bar would. */
  const joints = all.flatMap((now, i) => {
    const next = all[i + 1] ?? (loops ? all[0] : undefined);
    const last = now.notes.at(-1);
    const first = next?.notes[0];
    if (!next || !last || !first) return [];
    const inside = last.at - (now.notes[0]?.at ?? 0);
    const usual = now.notes.length > 1 ? inside / (now.notes.length - 1) : HURRY;
    const seconds = first.at > last.at ? first.at - last.at : usual;
    return [{ from: now.key, to: next.key, last, first, seconds }];
  });
  /** A finger that ends a bar and starts the next one is the hardest to notice. */
  const jointCost = (a: Way, b: Way, { last, first, seconds }: (typeof joints)[number]) => {
    const fingers = [a.fingers.at(-1) ?? 1, b.fingers[0] ?? 1] as const;
    const isAgain = fingers[0] === fingers[1] && last.string === first.string;
    return pluckCost(last, first, fingers, seconds, options) + (isAgain ? 1 : 0);
  };
  const count = new Map<string, number>();
  for (const { key } of all) count.set(key, (count.get(key) ?? 0) + 1);
  type Choice = ReadonlyMap<string, Way>;
  const costOf = (choice: Choice) => {
    let cost = choice.get(all[0]?.key ?? "")?.fingers[0] === 2 ? 0.3 : 0;
    for (const [key, way] of choice) {
      cost += (way.cost + (way.fingers[0] === 2 ? 0.1 : 0)) * (count.get(key) ?? 0);
    }
    for (const joint of joints) {
      const [a, b] = [choice.get(joint.from), choice.get(joint.to)];
      if (a && b) cost += jointCost(a, b, joint);
    }
    return cost;
  };
  /** Changes one bar at a time while it gets better. */
  const improve = (start: Choice) => {
    let best = { choice: start, cost: costOf(start) };
    for (let found = true; found; ) {
      found = false;
      for (const [key, ways] of kinds) {
        for (const way of ways) {
          const choice = new Map(best.choice).set(key, way);
          const cost = costOf(choice);
          if (cost >= best.cost - 1e-9) continue;
          best = { choice, cost };
          found = true;
        }
      }
    }
    return best;
  };
  const starts = [0, 1, 2, 3].map(
    (i) =>
      new Map(
        [...kinds].flatMap(([key, ways]) =>
          ways[i % ways.length] ? [[key, ways[i % ways.length] as Way] as const] : [],
        ),
      ),
  );
  const [best] = starts.map(improve).toSorted((a, b) => a.cost - b.cost);
  const result: PluckFinger[][] = bars.map(() => []);
  for (const { bar, key } of all) result[bar] = [...(best?.choice.get(key)?.fingers ?? [])];
  return result;
}

/** The fingers so far, from the last one to the first. */
interface Trail {
  readonly finger: Finger;
  readonly before: Trail | null;
}

/** The left hand covers one fret with each finger, and moves as little as it can. */
function pressAll(notes: readonly HandNote[]): Finger[] {
  /** Fret of the index, for a finger on a note. */
  const handAt = ({ fret }: HandNote, finger: Finger) => (fret ?? 0) - finger + 1;
  /** A little better with the strong fingers. */
  const weak = (finger: Finger) => [0, 0, 0.05, 0.15, 0.2][finger] ?? 0;
  let ways: { trail: Trail | null; cost: number }[] = [{ trail: null, cost: 0 }];
  for (const [i, note] of notes.entries()) {
    const before = notes[i - 1];
    const back = notes[i - 2];
    const isBack = back?.string === note.string && back.fret === note.fret;
    const rush = before ? 0.3 + hurry(note.at - before.at) : 0;
    const change = (from: Finger, to: Finger) => {
      if (!before) return 0;
      if (note.string === before.string && note.fret === before.fret) return from === to ? 0 : 4;
      if (note.how === "slide") return from === to ? 0 : 3;
      const moved = Math.abs(handAt(note, to) - handAt(before, from));
      const shift = moved === 0 ? 0 : 1.2 + 0.4 * Math.min(6, moved);
      // The finger has to leave the string to press again.
      const again = from !== to ? 0 : note.fret === before.fret ? 0.8 : 1.6;
      return (shift + again) * rush;
    };
    const allowed = FINGERS.filter((finger) =>
      note.left ? note.left === finger : handAt(note, finger) >= 1,
    );
    ways = allowed.flatMap((finger) => {
      const costs = ways.map(({ trail, cost }) => ({
        trail: { finger, before: trail },
        cost:
          cost +
          weak(finger) +
          (trail ? change(trail.finger, finger) : 0) +
          // Coming back to a note, the hand remembers the finger.
          (isBack && trail?.before && trail.before.finger !== finger ? 2 : 0),
      }));
      return costs.toSorted((a, b) => a.cost - b.cost).slice(0, 1);
    });
  }
  const fingers: Finger[] = [];
  let trail = ways.toSorted((a, b) => a.cost - b.cost)[0]?.trail ?? null;
  for (; trail; trail = trail.before) fingers.push(trail.finger);
  return fingers.reverse();
}

/** Fingers of the left hand. A bar that comes back is played the same way. */
function pressBars(bars: readonly (readonly HandNote[])[], loops: boolean): Finger[][] {
  const pressed = bars.map((notes) => notes.filter(({ fret }) => fret !== null && fret > 0));
  const solve = (notes: readonly (readonly HandNote[])[]): Finger[][] => {
    const all = notes.flat();
    // Played twice, the first time already knows where it comes back to.
    const length = (all.at(-1)?.at ?? 0) - (all[0]?.at ?? 0);
    const span = length * (1 + 1 / Math.max(1, all.length - 1)) + TOGETHER;
    const laps = loops ? [...all, ...all.map((each) => ({ ...each, at: each.at + span }))] : all;
    const fingers = pressAll(laps).slice(-all.length);
    let from = 0;
    return notes.map(({ length }) => {
      from += length;
      return fingers.slice(from - length, from);
    });
  };
  const free = solve(pressed);
  const keys = pressed.map((notes) =>
    notes.map(({ string, fret, how, left }) => [string, fret, how, left].join("/")).join(" "),
  );
  /** How each kind of bar is played, and how many times. */
  const kinds = new Map<string, Map<string, number>>();
  for (const [bar, key] of keys.entries()) {
    const found = kinds.get(key) ?? new Map<string, number>();
    const fingers = (free[bar] ?? []).join("");
    kinds.set(key, found.set(fingers, (found.get(fingers) ?? 0) + 1));
  }
  if ([...kinds.values()].every(({ size }) => size === 1)) return free;
  return solve(
    pressed.map((notes, bar) => {
      const [usual] = [...(kinds.get(keys[bar] ?? "") ?? [])].toSorted((a, b) => b[1] - a[1]);
      return notes.map((note, i) => ({ ...note, left: Number(usual?.[0][i]) as Finger }));
    }),
  );
}

/**
 * A comfortable way to play some bars with both hands: what the player chose is kept,
 * and the rest is worked out around it.
 */
export function fingerBars(
  bars: readonly (readonly HandNote[])[],
  loops: boolean,
  options: FingerOptions,
): Fingering[][] {
  const all = bars.flat();
  const together = (note: HandNote) => all.filter((each) => Math.abs(each.at - note.at) < TOGETHER);
  const isAlone = (note: HandNote) => together(note).length === 1;
  const isPlucked = (note: HandNote) => !LEGATO.has(note.how);
  const plucks = bars.map((notes) => notes.filter((note) => isPlucked(note) && isAlone(note)));
  const right = new Map<HandNote, PluckFinger>();
  for (const [bar, fingers] of pluckBars(plucks, loops, options).entries()) {
    for (const [i, finger] of fingers.entries()) {
      const note = plucks[bar]?.[i];
      if (note) right.set(note, finger);
    }
  }
  for (const note of all) {
    if (!isPlucked(note) || isAlone(note)) continue;
    const place = together(note)
      .toSorted((a, b) => a.string - b.string)
      .indexOf(note);
    const finger = note.right ?? PLUCK[place];
    if (finger) right.set(note, finger);
  }
  const left = new Map<HandNote, Finger>();
  for (const [bar, fingers] of pressBars(bars, loops).entries()) {
    const pressed = bars[bar]?.filter(({ fret }) => fret !== null && fret > 0) ?? [];
    for (const [i, note] of pressed.entries()) {
      const finger = fingers[i];
      if (finger) left.set(note, finger);
    }
  }
  return bars.map((notes) =>
    notes.map((note) => ({
      left: note.fret === 0 ? 0 : (left.get(note) ?? null),
      right: right.get(note) ?? null,
    })),
  );
}

/** Exercises are learned slowly and end up fast: the fingers have to work then. */
const GOAL_BPM = 120;
const BEATS = 4;

/** Fingers for the notes of a series, one for each step. */
export function fingerSeries(
  series: readonly Step[],
  notesPerBeat: number,
  options: FingerOptions,
): Fingering[] {
  const spacing = 60 / GOAL_BPM / notesPerBeat;
  const places = BEATS * notesPerBeat;
  const hasBars = series.some(({ slot }) => slot !== null);
  const bars: HandNote[][] = [];
  const at: [number, number][] = [];
  for (const [i, { slot, at: where, finger }] of series.entries()) {
    const [place] = where;
    if (!place) return series.map(() => ({ left: null, right: null }));
    const bar = hasBars ? Math.floor((slot ?? i) / places) : 0;
    while (bars.length <= bar) bars.push([]);
    const notes = bars[bar] ?? [];
    at.push([bar, notes.length]);
    notes.push({
      ...place,
      at: (slot ?? i) * spacing,
      ...(finger !== null && { left: finger as Finger }),
    });
  }
  // Only what has bars goes around: the rest ends, and is counted in again.
  const found = fingerBars(bars, hasBars, options);
  return at.map(([bar, i]) => found[bar]?.[i] ?? { left: null, right: null });
}

/** Fingers that the player chose for a note of a song. */
export interface ChosenFingers {
  readonly left?: Finger | undefined;
  readonly right?: PluckFinger | undefined;
}

type Bars = { readonly bars: readonly SongBar[]; readonly notes: readonly PlacedNote[] };

const notesByBar = ({ bars, notes }: Bars) =>
  bars.map(({ at, beats }) =>
    notes
      .filter((note) => note.at >= at - 0.001 && note.at < at + beats - 0.001)
      .toSorted((a, b) => a.at - b.at || a.string - b.string),
  );

/** Names each note by its bar and its place in it: equal bars share what the player chose. */
export function fingerKeys(song: Bars): Map<PlacedNote, string> {
  return new Map(
    notesByBar(song).flatMap((notes, bar) => {
      const start = song.bars[bar]?.at ?? 0;
      const key = notes
        .map(({ at, string, fret, how }) => [round(at - start), string, fret, how].join("/"))
        .join(" ");
      return notes.map((note, i) => [note, `${key}#${i}`] as const);
    }),
  );
}

/** Fingers for every note of a song, at its own tempo. */
export function fingerSong(
  song: Bars,
  options: FingerOptions,
  chosen: ReadonlyMap<PlacedNote, ChosenFingers> = new Map(),
): Map<PlacedNote, Fingering> {
  let seconds = 0;
  const byBar = notesByBar(song);
  const written = song.bars.map(({ at, beats, bpm }, bar) => {
    const start = seconds;
    seconds += (beats * 60) / bpm;
    return (byBar[bar] ?? []).map((note) => ({ note, at: start + ((note.at - at) * 60) / bpm }));
  });
  const found = fingerBars(
    written.map((bar) =>
      bar.map(({ note, at }) => ({
        at,
        string: note.string,
        fret: note.fret,
        how: note.how,
        ...chosen.get(note),
      })),
    ),
    false,
    options,
  );
  return new Map(
    written.flatMap((bar, i) =>
      bar.flatMap(({ note }, j) => {
        const fingers = found[i]?.[j];
        return fingers ? [[note, fingers] as const] : [];
      }),
    ),
  );
}
