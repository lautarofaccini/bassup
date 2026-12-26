import type { Step } from "./exercise.ts";
import {
  type Habits,
  type Lap,
  learnHabits,
  type PluckFinger,
  type PluckOptions,
  pluck,
  type Stroke,
} from "./plucking.ts";
import type { PlacedNote, SongBar } from "./song.ts";

/** Left hand: 1 is the index and 4 the little finger. */
export type Finger = 1 | 2 | 3 | 4;
/** What each hand does with a note. Null when it does nothing, or nobody can tell. */
export interface Fingering {
  /** 0 for an open string. */
  readonly left: Finger | 0 | null;
  readonly right: PluckFinger | null;
}

/** A note as the hands see it. */
export interface HandNote {
  /** In seconds, as fast as it will be played. */
  readonly at: number;
  /** In beats, from the beginning and from the start of its bar. */
  readonly beat: number;
  readonly inBar: number;
  readonly string: number;
  /** Null for a muted hit. */
  readonly fret: number | null;
  readonly how?: PlacedNote["how"];
  /** Fingers that the player chose. */
  readonly left?: Finger | undefined;
  readonly right?: PluckFinger | undefined;
}

/** Two notes at once: the index on the lower one. */
const PLUCK: readonly PluckFinger[] = [1, 2];
const FINGERS: readonly Finger[] = [1, 2, 3, 4];
/** With this time between two notes the hand is in a hurry, in seconds. */
const HURRY = 0.25;
const TOGETHER = 0.02;
/** Notes that the left hand makes sound. */
const LEGATO: ReadonlySet<string | undefined> = new Set(["hammer", "pull", "slide", "tap"]);

const hurry = (seconds: number) => Math.min(2, HURRY / Math.max(0.01, seconds));

const round = (value: number) => Math.round(value * 100);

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

/** What the right hand has to do with each note. */
function strokesOf(notes: readonly HandNote[]): Stroke[] {
  return notes.map((note, i) => {
    const isNear = (other: HandNote | undefined) =>
      other !== undefined && Math.abs(other.at - note.at) < TOGETHER;
    return {
      ...note,
      plucked: !LEGATO.has(note.how) && !isNear(notes[i - 1]) && !isNear(notes[i + 1]),
    };
  });
}

/**
 * A comfortable way to play some bars with both hands: what the player chose is kept,
 * and the rest is worked out around it.
 */
export function fingerBars(
  bars: readonly (readonly HandNote[])[],
  lap: Lap | null,
  options: PluckOptions,
): Fingering[][] {
  const all = bars.flat();
  const strokes = strokesOf(all);
  const isPlucked = (note: HandNote) => !LEGATO.has(note.how);
  const together = (note: HandNote) => all.filter((each) => Math.abs(each.at - note.at) < TOGETHER);
  const isAlone = (note: HandNote) => together(note).length === 1;
  const right = new Map<HandNote, PluckFinger>();
  for (const [i, finger] of pluck(strokes, lap, options).fingers.entries()) {
    const note = all[i];
    if (note && finger) right.set(note, finger);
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
  for (const [bar, fingers] of pressBars(bars, lap !== null).entries()) {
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
  options: PluckOptions,
): Fingering[] {
  const places = BEATS * notesPerBeat;
  const hasBars = series.some(({ slot }) => slot !== null);
  const bars: HandNote[][] = [];
  const at: [number, number][] = [];
  for (const [i, { slot, at: where, finger, how }] of series.entries()) {
    const [place] = where;
    if (!place) return series.map(() => ({ left: null, right: null }));
    const bar = hasBars ? Math.floor((slot ?? i) / places) : 0;
    while (bars.length <= bar) bars.push([]);
    const notes = bars[bar] ?? [];
    at.push([bar, notes.length]);
    notes.push({
      ...place,
      at: ((slot ?? i) / notesPerBeat) * (60 / GOAL_BPM),
      beat: (slot ?? i) / notesPerBeat,
      inBar: ((slot ?? i) / notesPerBeat) % BEATS,
      ...(how !== null && { how }),
      ...(finger !== null && { left: finger as Finger }),
    });
  }
  // Only what has bars goes around: the rest ends, and is counted in again.
  const beats = bars.length * BEATS;
  const lap = hasBars ? { beats, seconds: (beats * 60) / GOAL_BPM } : null;
  const found = fingerBars(bars, lap, options);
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

/** Names for a note: `alike` is the same one in equal bars, and `here` only this one. */
export interface FingerKeys {
  readonly here: string;
  readonly alike: string;
}

/** Names each note by its bar and its place in it. */
export function fingerKeys(song: Bars): Map<PlacedNote, FingerKeys> {
  return new Map(
    notesByBar(song).flatMap((notes, bar) => {
      const start = song.bars[bar]?.at ?? 0;
      const key = notes
        .map(({ at, string, fret, how }) => [round(at - start), string, fret, how].join("/"))
        .join(" ");
      return notes.map((note, i) => {
        const alike = `${key}#${i}`;
        return [note, { here: `${bar}@${alike}`, alike }] as const;
      });
    }),
  );
}

/** The notes of a song as the hands see them, bar by bar, at its own tempo. */
function handsOn(song: Bars, chosen: ReadonlyMap<PlacedNote, ChosenFingers>) {
  let seconds = 0;
  const byBar = notesByBar(song);
  return song.bars.map(({ at, beats, bpm }, bar) => {
    const start = seconds;
    seconds += (beats * 60) / bpm;
    return (byBar[bar] ?? []).map((note) => {
      const inBar = note.at - at;
      const { string, fret, how } = note;
      const hand: HandNote = {
        at: start + (inBar * 60) / bpm,
        beat: note.at,
        inBar,
        string,
        fret,
        how,
        ...chosen.get(note),
      };
      return { note, hand };
    });
  });
}

/** Fingers for every note of a song. */
export function fingerSong(
  song: Bars,
  options: PluckOptions,
  chosen: ReadonlyMap<PlacedNote, ChosenFingers> = new Map(),
): Map<PlacedNote, Fingering> {
  const written = handsOn(song, chosen);
  const found = fingerBars(
    written.map((bar) => bar.map(({ hand }) => hand)),
    null,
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

/** Bars around a correction that explain it. */
const AROUND = 2;

/** The habits of the player after choosing a finger of the right hand for a note. */
export function learnFromSong(
  song: Bars,
  options: PluckOptions,
  chosen: ReadonlyMap<PlacedNote, ChosenFingers>,
  note: PlacedNote,
  finger: PluckFinger,
): Habits {
  const written = handsOn(song, new Map([...chosen].filter(([each]) => each !== note)));
  const bar = written.findIndex((notes) => notes.some((each) => each.note === note));
  const near = written.slice(Math.max(0, bar - AROUND), bar + AROUND + 1).flat();
  const at = near.findIndex((each) => each.note === note);
  const { habits = {}, rakes } = options;
  const strokes = strokesOf(near.map(({ hand }) => hand));
  // Whoever reads from the left corrects the first one that is wrong: those before were fine.
  const wanted = new Map<number, PluckFinger>();
  for (const [i, kept] of pluck(strokes, null, options).fingers.slice(0, at).entries()) {
    if (kept) wanted.set(i, kept);
  }
  return learnHabits(habits, strokes, wanted.set(at, finger), { rakes });
}

/** The camera takes a finger for the one next to it. Two away, it was never wrong. */
const CERTAIN = 2;

/** Whether the finger that the camera saw is surely not the one asked. */
export const isOtherFinger = (seen: number, asked: number) =>
  asked > 0 && Math.abs(seen - asked) >= CERTAIN;
