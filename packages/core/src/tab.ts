import type { MaybeNote } from "./bass-notes.ts";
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

/** Two of these closer than this are the same pluck, in seconds. */
const SAME_PLUCK = 0.07;
/** Less sure than this, nothing was played. */
const SURE = 0.3;
/** A finger on the place of a note makes it this much more likely. */
const PRESSED = 0.25;

/** Of all that may be a note, what was played. `isPressed` is what the camera saw. */
export function chooseNotes(
  maybe: readonly MaybeNote[],
  isPressed: (at: number, midi: number) => boolean = () => false,
): { at: number; midi: number }[] {
  const notes: { at: number; midi: number; sure: number }[] = [];
  for (const { at, sure } of maybe) {
    let best = { at, midi: 0, sure: 0 };
    for (const [midi, heard] of sure) {
      // It never makes a note of what was not heard at all.
      const likely = heard > SURE / 2 && isPressed(at, midi) ? heard + PRESSED : heard;
      if (likely > best.sure) best = { at, midi, sure: likely };
    }
    if (best.sure < SURE) continue;
    const last = notes.at(-1);
    if (!last || at - last.at >= SAME_PLUCK) notes.push(best);
    else if (best.sure > last.sure) notes[notes.length - 1] = best;
  }
  return notes.map(({ at, midi }) => ({ at, midi }));
}

/** Adds the muted hits that a detector found where there is no note. */
export const addHits = (
  notes: readonly TakenPluck[],
  plucks: readonly TakenPluck[],
): TakenPluck[] =>
  [
    ...notes,
    ...plucks.filter(
      ({ at, midi }) => midi === null && !notes.some((note) => Math.abs(note.at - at) < SAME),
    ),
  ].toSorted((a, b) => a.at - b.at);

const isBent = (how: string) => how === "bend" || how === "vibrato";

/** Puts together the plucks, the techniques and when each note ended. */
export function readTake(
  plucks: readonly TakenPluck[],
  curve: readonly CurveMoment[],
  techniques: readonly (Omit<TechniqueEvent, "technique"> & {
    readonly technique: TabTechnique;
  })[],
  gate: number,
  /** Every note is among the plucks, also those of a technique. */
  hasAll = false,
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
    const same = starts.find(
      (each) =>
        Math.abs(each.at - at) < SAME && each.midi !== null && (!hasAll || each.midi === midi),
    );
    if (same) Object.assign(same, { midi, how: technique });
    else if (!hasAll) starts.push({ at, midi, how: technique });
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

/** A note that comes back is played where it was: how much worse is any other place. */
const ELSEWHERE = 3;
/** How much each fret between the note and the hand that the camera saw counts. */
const AWAY = 0.5;

/** What the camera saw of a note: its place, or only where the hand was. */
export interface SeenNote {
  readonly place: Position | null;
  readonly hand: number | null;
}

/** Null for the fret of a muted hit. */
type Placed = { readonly string: number; readonly fret: number | null };

/**
 * Where each note was played. The camera tells some of them; for the rest, the hand
 * moves as little as possible, and a note that comes back stays on its place. Notes
 * outside the neck are left out.
 */
export function placeNotes<Note extends { readonly midi: number | null }>(
  notes: readonly Note[],
  instrument: Instrument,
  tuning: Tuning,
  seen: (note: Note) => SeenNote | null = () => null,
): (Note & Placed)[] {
  const told = new Map(notes.map((note) => [note, note.midi === null ? null : seen(note)]));
  const place = (usual: ReadonlyMap<number, number>) =>
    placeAll(notes, instrument, tuning, (note) => told.get(note) ?? null, usual);
  const times = new Map<number, Map<number, number>>();
  for (const { midi, string } of place(new Map())) {
    if (midi === null) continue;
    const strings = times.get(midi) ?? new Map<number, number>();
    times.set(midi, strings.set(string, (strings.get(string) ?? 0) + 1));
  }
  const most = (strings: ReadonlyMap<number, number>) =>
    [...strings].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return place(new Map([...times].map(([midi, strings]) => [midi, most(strings)])));
}

function placeAll<Note extends { readonly midi: number | null }>(
  notes: readonly Note[],
  instrument: Instrument,
  tuning: Tuning,
  seen: (note: Note) => SeenNote | null,
  /** The string where each note is most of the times. */
  usual: ReadonlyMap<number, number>,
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
    const isTold = places.some((each) => each.string === told?.place?.string);
    const often = usual.get(note.midi);
    played.push(note);
    ways = places.map((place) => {
      let own = HIGH * place.fret;
      if (isTold && place.string !== told?.place?.string) own += UNSEEN;
      if (often !== undefined && place.string !== often) own += ELSEWHERE;
      // An open string is played with the hand anywhere.
      if (told?.hand != null && place.fret > 0) {
        own += AWAY * Math.max(0, Math.abs(place.fret - told.hand) - 1);
      }
      let best: Way | null = null;
      let cost = own;
      for (const way of ways) {
        const away =
          place.fret === 0 || way.hand === null
            ? 0
            : Math.max(0, Math.abs(place.fret - way.hand) - REACH) +
              0.1 * Math.abs(place.fret - way.hand);
        const across = Math.abs(place.string - way.place.string);
        const total = way.cost + own + away + STRING_COST * across;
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

/** Usual jump from one note to the next off the pulse, in sixteenths. */
const JITTER = 0.55;
/** How far a player drifts from the metronome, in sixteenths. */
const DRIFT = 1.5;
/** Most riffs are written in eighths: the places between them need a reason. */
const BETWEEN = 1;
/** Sixteenths around the nearest one that are tried. */
const AROUND = 3;
/** Delays that are tried around the expected one, in sixteenths. */
const DELAYS = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5] as const;
/** Who follows a click usually comes a bit late. In sixteenths, and how much that varies. */
const USUALLY_LATE = 0.5;
const LIKELY = 1.5;

export interface Quantized {
  /** The sixteenth of each note. */
  readonly slots: readonly number[];
  /** How late the notes are, in seconds. */
  readonly delay: number;
}

/**
 * Takes the notes to the sixteenths. Nobody follows the metronome exactly: who plays gets
 * ahead and falls behind little by little, so each note is measured against the one before
 * and not only against the pulse. `times` go from the earliest to the latest.
 */
export function quantize(times: readonly number[], slot: number, expected: number): Quantized {
  if (times.length === 0) return { slots: [], delay: expected };
  let best: { cost: number; slots: number[] } | null = null;
  for (const by of DELAYS) {
    const found = follow(times, slot, expected + by * slot);
    const cost = found.cost + ((by - USUALLY_LATE) / LIKELY) ** 2;
    if (!best || cost < best.cost) best = { cost, slots: found.slots };
  }
  const slots = best?.slots ?? [];
  const late = times.map((at, i) => at - (slots[i] ?? 0) * slot).sort((x, y) => x - y);
  return { slots, delay: late[late.length >> 1] ?? expected };
}

function follow(times: readonly number[], slot: number, delay: number) {
  interface Way {
    readonly slot: number;
    /** How late the note is, in sixteenths. */
    readonly late: number;
    readonly cost: number;
    readonly before: Way | null;
  }
  let ways: Way[] = [];
  for (const [i, at] of times.entries()) {
    const place = (at - delay) / slot;
    const next: Way[] = [];
    for (let j = Math.round(place) - AROUND; j <= Math.round(place) + AROUND; j++) {
      const late = place - j;
      const own = (late / DRIFT) ** 2 + (j & 1 ? BETWEEN : 0);
      let before: Way | null = null;
      let least = i === 0 ? own : Number.POSITIVE_INFINITY;
      for (const way of ways) {
        if (way.slot >= j) continue;
        // The longer it takes, the more it can drift.
        const room = JITTER * Math.sqrt(Math.max(1, (j - way.slot) / 2));
        const cost = way.cost + own + ((late - way.late) / room) ** 2;
        if (cost < least) [least, before] = [cost, way];
      }
      if (Number.isFinite(least)) next.push({ slot: j, late, cost: least, before });
    }
    ways = next;
  }
  let way: Way | null = ways.reduce((a, b) => (b.cost < a.cost ? b : a));
  const { cost } = way;
  const slots: number[] = [];
  for (; way; way = way.before) slots.push(way.slot);
  return { cost, slots: slots.reverse() };
}

/** Writes the notes on their sixteenths. The ones before the first beat are left out. */
export function toTab(
  notes: readonly (TakenNote & { readonly string: number; readonly fret: number | null })[],
  slots: readonly number[],
  bpm: number,
): TabNote[] {
  const seconds = 60 / bpm / SLOTS_PER_BEAT;
  const tab: TabNote[] = [];
  for (const [i, { at, end, string, fret, how }] of notes.entries()) {
    const slot = slots[i] ?? -1;
    if (slot < 0) continue;
    // Until the next one if it nearly gets there: nobody writes such a short rest.
    const room = (slots[i + 1] ?? Number.POSITIVE_INFINITY) - slot;
    const length = Math.min(room, Math.max(1, Math.round((end - at) / seconds)));
    tab.push({ slot, length, string, fret, ...(how && { how }) });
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

/** An eighth: what is usually written. */
const USUAL_LENGTH = 2;

/** Writes a fret on a place, over the note that was there. Null for a muted hit. */
export function writeFret(
  tab: readonly TabNote[],
  { slot, string }: { readonly slot: number; readonly string: number },
  fret: number | null,
  bars: number,
): readonly TabNote[] {
  const old = tab.find((note) => note.slot === slot && note.string === string);
  const next = Math.min(
    bars * SLOTS_PER_BAR,
    ...tab.filter((note) => note.string === string && note.slot > slot).map((note) => note.slot),
  );
  const length = old?.length ?? Math.min(USUAL_LENGTH, next - slot);
  const { how } = old ?? {};
  const written: TabNote = { slot, length, string, fret, ...(fret !== null && how && { how }) };
  return changeNote(
    tab.filter((note) => note !== old),
    written,
    {},
    bars,
  );
}

type Fretted = Pick<TabNote, "string" | "fret">;
const isSamePlace = (a: Fretted, b: Fretted) => a.string === b.string && a.fret === b.fret;

/** The notes on a place, wherever they come. */
export const equalNotes = (tab: readonly TabNote[], from: Fretted): TabNote[] =>
  tab.filter((note) => isSamePlace(note, from));

/** Takes to another place all the notes that were on one. */
export function changeEqual(
  tab: readonly TabNote[],
  from: Fretted,
  { string, fret }: Fretted,
): readonly TabNote[] {
  return tab
    .map((note) => {
      const isTaken = tab.some(
        (each) => each !== note && each.slot === note.slot && each.string === string,
      );
      return isSamePlace(note, from) && !isTaken ? { ...note, string, fret } : note;
    })
    .toSorted((a, b) => a.slot - b.slot || a.string - b.string);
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
