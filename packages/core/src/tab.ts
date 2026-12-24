import { type Instrument, type Position, positionsOf, type Tuning } from "./instrument.ts";
import type { CurveMoment, Technique, TechniqueEvent } from "./technique.ts";

/** Places of a bar: sixteenth notes in four beats. */
export const SLOTS_PER_BEAT = 4;
export const SLOTS_PER_BAR = 16;

export type TabTechnique = Technique | "tap";

/** A note on the tablature. Its moment and its length are in sixteenths. */
export interface TabNote {
  readonly slot: number;
  readonly length: number;
  readonly string: number;
  /** Null for a muted hit. */
  readonly fret: number | null;
  readonly how?: TabTechnique | undefined;
}

/** A note as it was played, in seconds. */
export interface TakenNote {
  readonly at: number;
  readonly end: number;
  /** Null for a muted hit. */
  readonly midi: number | null;
  readonly how?: TabTechnique | undefined;
}

export interface TakenPluck {
  readonly at: number;
  readonly midi: number | null;
  readonly level: number;
}

/** A change that was heard twice, as a pluck and as a technique, in seconds. */
const SAME = 0.12;
/** The string is silent once it stays under the gate for this long, in seconds. */
const SILENT = 0.06;
/** A muted hit is at least this loud next to a usual pluck: less is only a finger. */
const HIT = 0.4;
/** A note that ends before this was a noise, in seconds. */
const SHORTEST = 0.05;
const HIT_LENGTH = 0.08;

const isBent = (how: string) => how === "bend" || how === "vibrato";

/** Puts together the plucks, the techniques and when each note ended. */
export function readTake(
  plucks: readonly TakenPluck[],
  curve: readonly CurveMoment[],
  techniques: readonly (Omit<TechniqueEvent, "technique"> & {
    readonly technique: TabTechnique;
  })[],
  gate: number,
): TakenNote[] {
  const levels = plucks.filter(({ midi }) => midi !== null).map(({ level }) => level);
  const usual = levels.toSorted((a, b) => a - b)[levels.length >> 1] ?? 0;
  const starts: { at: number; midi: number | null; how?: TabTechnique }[] = plucks
    .filter(({ midi, level }) => midi !== null || level >= Math.max(gate, HIT * usual))
    .map(({ at, midi }) => ({ at, midi: midi === null ? null : Math.round(midi) }));
  for (const { technique, at, to } of techniques) {
    const midi = Math.round(to);
    if (isBent(technique)) {
      const bent = starts.findLast((each) => each.at <= at + SAME && each.midi !== null);
      if (bent) bent.how = technique;
      continue;
    }
    const same = starts.find((each) => Math.abs(each.at - at) < SAME && each.midi !== null);
    if (same) Object.assign(same, { midi, how: technique });
    else starts.push({ at, midi, how: technique });
  }
  starts.sort((a, b) => a.at - b.at);
  return starts.flatMap((start, i) => {
    const next = starts[i + 1]?.at ?? Number.POSITIVE_INFINITY;
    const end =
      start.midi === null
        ? Math.min(next, start.at + HIT_LENGTH)
        : Math.min(next, endOf(curve, start.at, gate));
    if (start.midi !== null && end - start.at < SHORTEST) return [];
    return [{ ...start, end }];
  });
}

/** When a string stopped sounding. */
function endOf(curve: readonly CurveMoment[], from: number, gate: number): number {
  let quiet: number | null = null;
  let last = from;
  for (const { at, level } of curve) {
    if (at < from + SHORTEST) continue;
    last = at;
    if (level >= gate) quiet = null;
    else quiet ??= at;
    if (quiet !== null && at - quiet >= SILENT) return quiet;
  }
  return quiet ?? last;
}

/** How much worse is a place that is not the one that the camera saw, in frets. */
const UNSEEN = 12;
/** Changing string costs less than moving the hand. */
const STRING_COST = 0.4;
/** The hand covers this many frets without moving. */
const REACH = 3;
/** High frets are played less often. */
const HIGH = 0.08;

/** Null for the fret of a muted hit. */
type Placed = { readonly string: number; readonly fret: number | null };

/**
 * Where each note was played. The camera tells some of them; for the rest, the hand
 * moves as little as possible. Notes outside the neck are left out.
 */
export function placeNotes<Note extends { readonly midi: number | null }>(
  notes: readonly Note[],
  instrument: Instrument,
  tuning: Tuning,
  seen: (note: Note) => Position | null = () => null,
): (Note & Placed)[] {
  interface Way {
    readonly place: Position;
    /** Where the hand is: an open string does not move it. */
    readonly hand: number | null;
    readonly cost: number;
    readonly before: Way | null;
  }
  let ways: Way[] = [];
  const played: Note[] = [];
  for (const note of notes) {
    if (note.midi === null) continue;
    const places = positionsOf(instrument, tuning, note.midi);
    if (places.length === 0) continue;
    const told = seen(note);
    const isTold = places.some((each) => each.string === told?.string);
    played.push(note);
    ways = places.map((place) => {
      const own = HIGH * place.fret + (isTold && place.string !== told?.string ? UNSEEN : 0);
      let best: Way | null = null;
      let cost = own;
      for (const way of ways) {
        const away =
          place.fret === 0 || way.hand === null
            ? 0
            : Math.max(0, Math.abs(place.fret - way.hand) - REACH) +
              0.1 * Math.abs(place.fret - way.hand);
        const total =
          way.cost + own + away + STRING_COST * Math.abs(place.string - way.place.string);
        if (!best || total < cost) {
          best = way;
          cost = total;
        }
      }
      return { place, hand: place.fret || (best?.hand ?? null), cost, before: best };
    });
  }
  const found = new Map<Note, Position>();
  let way = ways.toSorted((a, b) => a.cost - b.cost)[0] ?? null;
  for (const note of played.toReversed()) {
    if (way) found.set(note, way.place);
    way = way?.before ?? null;
  }
  let string = 0;
  return notes.flatMap((note): (Note & Placed)[] => {
    const place = found.get(note);
    if (place) string = place.string;
    if (note.midi === null) return [{ ...note, string, fret: null }];
    return place ? [{ ...note, ...place }] : [];
  });
}

/**
 * The equipment delays everything by the same time. It is the one that leaves the notes
 * closest to the sixteenths, near the expected one.
 */
export function findDelay(times: readonly number[], slot: number, expected: number): number {
  if (times.length === 0) return expected;
  const turn = (2 * Math.PI) / slot;
  const x = times.reduce((sum, at) => sum + Math.cos(turn * at), 0);
  const y = times.reduce((sum, at) => sum + Math.sin(turn * at), 0);
  // Without a common pulse there is nothing to learn from the notes.
  if (Math.hypot(x, y) < 0.3 * times.length) return expected;
  const phase = Math.atan2(y, x) / turn;
  return phase + slot * Math.round((expected - phase) / slot);
}

/** Takes the notes to the sixteenths. `at` counts from the first beat. */
export function toTab(
  notes: readonly (TakenNote & { readonly string: number; readonly fret: number | null })[],
  bpm: number,
  delay: number,
): TabNote[] {
  const slot = 60 / bpm / SLOTS_PER_BEAT;
  const tab: TabNote[] = [];
  for (const { at, end, string, fret, how } of notes) {
    const from = Math.round((at - delay) / slot);
    if (from < 0) continue;
    const length = Math.max(1, Math.round((end - at) / slot));
    const last = tab.at(-1);
    // Two notes on the same sixteenth: the second one goes to the next.
    const start = last && last.slot >= from && last.string === string ? last.slot + 1 : from;
    if (last && last.string === string && last.slot + last.length > start) {
      tab[tab.length - 1] = { ...last, length: start - last.slot };
    }
    tab.push({ slot: start, length, string, fret, ...(how && { how }) });
  }
  return tab;
}

/** Notes between two bars, counted from the first one. The second is left out. */
export const barsOf = (tab: readonly TabNote[], from: number, to: number): TabNote[] =>
  tab.flatMap((note) => {
    const slot = note.slot - from * SLOTS_PER_BAR;
    const room = (to - from) * SLOTS_PER_BAR - slot;
    if (slot < 0 || room <= 0) return [];
    return [{ ...note, slot, length: Math.min(note.length, room) }];
  });

const SIGNS: Record<TabTechnique, string> = {
  hammer: "h",
  pull: "p",
  slide: "/",
  bend: "b",
  vibrato: "~",
  tap: "t",
};
const BEFORE = new Set<TabTechnique>(["hammer", "pull", "slide", "tap"]);

/** What is written for a note: "7", "h7", "7b" or "x". */
export function tabLabel({ fret, how }: Pick<TabNote, "fret" | "how">): string {
  if (fret === null) return "x";
  if (!how) return String(fret);
  return BEFORE.has(how) ? SIGNS[how] + fret : fret + SIGNS[how];
}

/** Columns of each sixteenth: enough for "h12". */
const COLUMN = 3;

/** The tablature as plain text, the highest string on top. */
export function tabText(
  tab: readonly TabNote[],
  strings: readonly string[],
  barsPerLine = 2,
): string {
  const bars = Math.max(1, ...tab.map(({ slot }) => Math.floor(slot / SLOTS_PER_BAR) + 1));
  const wide = Math.max(...strings.map((name) => name.length));
  const lines: string[] = [];
  for (let first = 0; first < bars; first += barsPerLine) {
    const last = Math.min(bars, first + barsPerLine);
    strings.toReversed().forEach((name, i) => {
      const string = strings.length - 1 - i;
      let line = `${name.padEnd(wide)}|`;
      for (let bar = first; bar < last; bar++) {
        for (let place = 0; place < SLOTS_PER_BAR; place++) {
          const slot = bar * SLOTS_PER_BAR + place;
          const note = tab.find((each) => each.slot === slot && each.string === string);
          line += (note ? tabLabel(note) : "").padEnd(COLUMN, "-");
        }
        line += "|";
      }
      lines.push(line);
    });
    if (last < bars) lines.push("");
  }
  return lines.join("\n");
}

/**
 * Changes a note of the tablature. Returns the same one when the change does not fit:
 * outside the bars or over another note.
 */
export function changeNote(
  tab: readonly TabNote[],
  note: TabNote,
  change: Partial<TabNote>,
  bars: number,
): readonly TabNote[] {
  const changed = { ...note, ...change };
  const others = tab.filter((each) => each !== note);
  const isTaken = others.some(
    ({ slot, string }) => slot === changed.slot && string === changed.string,
  );
  const isOutside =
    changed.slot < 0 ||
    changed.length < 1 ||
    changed.slot + changed.length > bars * SLOTS_PER_BAR ||
    (changed.fret !== null && changed.fret < 0);
  if (isTaken || isOutside) return tab;
  return [...others, changed].sort((a, b) => a.slot - b.slot || a.string - b.string);
}
