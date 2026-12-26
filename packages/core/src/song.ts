import { type Instrument, type Position, positionsOf, type Tuning } from "./instrument.ts";
import { pitchClassOf } from "./notation.ts";
import {
  placeNotes,
  SLOTS_PER_BAR,
  SLOTS_PER_BEAT,
  type TabNote,
  type TabTechnique,
} from "./tab.ts";

/** A bar of a song. Its moments are in quarter notes from the start of the song. */
export interface SongBar {
  readonly at: number;
  readonly beats: number;
  readonly bpm: number;
}

export interface SongNote {
  readonly at: number;
  readonly length: number;
  /** Null for a muted hit. */
  readonly midi: number | null;
  /** Where it was written. Null when only the pitch is known. */
  readonly place: Position | null;
  readonly how?: TabTechnique | undefined;
}

export interface Song {
  readonly title: string;
  /** Open strings that it was written for, the lowest first. Empty when it does not say. */
  readonly strings: readonly number[];
  readonly bars: readonly SongBar[];
  readonly notes: readonly SongNote[];
}

/** A note of a song on the neck of the player. */
export type PlacedNote = SongNote & { readonly string: number; readonly fret: number | null };

export interface FittedSong extends Omit<Song, "notes"> {
  readonly notes: readonly PlacedNote[];
  /** Notes that this instrument does not have. */
  readonly lost: number;
}

/** The song on the instrument of the player: the same places if the strings are the same. */
export function fitSong(song: Song, instrument: Instrument, tuning: Tuning): FittedSong {
  const open = tuning.strings.map(({ midi }) => midi);
  // A bass with more strings has the ones of the song somewhere.
  const shift = open.findIndex((_, i) =>
    song.strings.every((midi, string) => open[i + string] === midi),
  );
  const isSame = song.strings.length > 0 && shift >= 0;
  const written = song.notes.flatMap((note): PlacedNote[] => {
    if (!note.place) return [];
    const string = note.place.string + shift;
    if (note.midi !== null && note.place.fret > instrument.frets) return [];
    return [{ ...note, string, fret: note.midi === null ? null : note.place.fret }];
  });
  if (isSame && song.notes.every(({ place }) => place)) {
    return { ...song, notes: written, lost: song.notes.length - written.length };
  }
  const notes = apart(placeNotes(song.notes, instrument, tuning), instrument, tuning);
  return { ...song, notes, lost: song.notes.length - notes.length };
}

/** Two notes at once need two strings. */
function apart(notes: PlacedNote[], instrument: Instrument, tuning: Tuning): PlacedNote[] {
  const taken = new Map<number, Set<number>>();
  return notes.flatMap((note) => {
    const strings = taken.get(note.at) ?? new Set();
    taken.set(note.at, strings);
    let place: { string: number; fret: number | null } | undefined = note;
    if (strings.has(note.string)) {
      place =
        note.midi === null
          ? undefined
          : positionsOf(instrument, tuning, note.midi).find(({ string }) => !strings.has(string));
    }
    if (!place) return [];
    strings.add(place.string);
    return [{ ...note, string: place.string, fret: place.fret }];
  });
}

/** An improvisation, to practise it like any other song. */
export function songOfTab(
  title: string,
  tab: readonly TabNote[],
  { bars, bpm, tuning }: { bars: number; bpm: number; tuning: Tuning },
): Song {
  const beats = SLOTS_PER_BAR / SLOTS_PER_BEAT;
  return {
    title,
    strings: tuning.strings.map(({ midi }) => midi),
    bars: Array.from({ length: bars }, (_, i) => ({ at: i * beats, beats, bpm })),
    notes: tab.map(({ slot, length, string, fret, how }) => ({
      at: slot / SLOTS_PER_BEAT,
      length: length / SLOTS_PER_BEAT,
      midi: fret === null ? null : (tuning.strings[string]?.midi ?? 0) + fret,
      place: { string, fret: fret ?? 0 },
      ...(how && { how }),
    })),
  };
}

/** Seconds from the start of a bar to a moment of the song, at a part of its speed. */
export function songTime(bars: readonly SongBar[], from: number, speed: number) {
  return (at: number): number => {
    let seconds = 0;
    for (const bar of bars.slice(from)) {
      const inside = Math.min(bar.beats, at - bar.at);
      if (inside <= 0) break;
      seconds += (inside * 60) / (bar.bpm * speed);
    }
    return seconds;
  };
}

/** The opposite: the moment of the song after so many seconds. */
export function songPlace(bars: readonly SongBar[], from: number, speed: number) {
  return (seconds: number): number => {
    let left = seconds;
    let at = bars[from]?.at ?? 0;
    for (const bar of bars.slice(from)) {
      const beat = 60 / (bar.bpm * speed);
      if (left < bar.beats * beat) return bar.at + left / beat;
      left -= bar.beats * beat;
      at = bar.at + bar.beats;
    }
    return at;
  };
}

/** What has to sound at a moment: more than one note is a chord. */
export interface AskedMoment {
  readonly at: number;
  readonly end: number;
  /** Empty for a muted hit: it is shown, but nobody judges it. */
  readonly midis: readonly number[];
}

/** The notes between two bars, in seconds from the first one. */
export function askSong(
  { bars, notes }: FittedSong,
  from: number,
  to: number,
  speed: number,
): { moments: AskedMoment[]; notes: PlacedNote[][]; seconds: number } {
  const start = bars[from]?.at ?? 0;
  const last = bars[to - 1];
  const end = last ? last.at + last.beats : start;
  const time = songTime(bars, from, speed);
  const groups: PlacedNote[][] = [];
  for (const note of notes.toSorted((a, b) => a.at - b.at)) {
    if (note.at < start - 0.001 || note.at >= end - 0.001) continue;
    const group = groups.at(-1);
    if (group?.[0] && note.at - group[0].at < 0.02) group.push(note);
    else groups.push([note]);
  }
  return {
    notes: groups,
    seconds: time(end),
    moments: groups.map((group) => ({
      at: time(group[0]?.at ?? 0),
      end: time(Math.min(end, Math.max(...group.map(({ at, length }) => at + length)))),
      midis: group.flatMap(({ midi }) => midi ?? []),
    })),
  };
}

export type SongMark = "right" | "early" | "late" | "wrong" | "missed" | "short" | "long" | "free";

export interface SongResult {
  /** One for each moment. */
  readonly marks: readonly SongMark[];
  /** When each one was played, in seconds. */
  readonly attacks: readonly (number | null)[];
  readonly right: number;
  /** Moments that are judged. */
  readonly asked: number;
  readonly extra: number;
  /** Of the equipment and the player together, in seconds. */
  readonly delay: number;
  readonly clean: boolean;
}

/** The delay of the equipment and the player lies between these, in seconds. */
const EARLIEST = -0.12;
const LATEST = 0.4;
/** Farther than this it is another note, in seconds. */
const NEAR = 0.25;
/** How far from the pulse a note is still on time, in seconds. */
const ON_TIME = 0.09;
/** A silence shorter than this is only the change of note, in seconds. */
const REST = 0.18;
/** How long a string may go on into a silence, in seconds. */
const RINGS = 0.15;
/** Less than this part of its length is too short. */
const HELD = 0.4;
const WORTH_HOLDING = 0.35;
/** A few loose notes do not spoil a pass. */
const CLEAN = 0.9;

export interface PlayedPluck {
  readonly attack: number;
  readonly midi: number;
  /** When the string stopped. */
  readonly end: number;
}

/** Compares a pass with the song: notes, moments, silences and lengths. */
export function judgeSong(
  asked: readonly AskedMoment[],
  played: readonly PlayedPluck[],
): SongResult {
  const reach = asked.map(({ at }, i) => {
    const before = asked[i - 1];
    const after = asked[i + 1];
    return Math.min(NEAR, before ? (at - before.at) / 2 : NEAR, after ? (after.at - at) / 2 : NEAR);
  });
  const fits = ({ midis }: AskedMoment, { midi }: PlayedPluck) =>
    midis.some((each) => pitchClassOf(each) === pitchClassOf(midi));
  const pair = (offset: number) => {
    const free = new Set(played);
    return asked.map((moment, i) => {
      const away = (note: PlayedPluck) => Math.abs(note.attack - moment.at - offset);
      const best = [...free]
        .filter((note) => away(note) < (reach[i] ?? NEAR) && fits(moment, note))
        .sort((a, b) => away(a) - away(b))[0];
      if (best) free.delete(best);
      return best ?? null;
    });
  };
  let offset = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let candidate = EARLIEST; candidate <= LATEST; candidate += 0.02) {
    const cost = pair(candidate).reduce(
      (sum, note, i) =>
        sum + (note ? Math.abs(note.attack - (asked[i]?.at ?? 0) - candidate) : NEAR),
      0,
    );
    if (cost >= least - 1e-9) continue;
    least = cost;
    offset = candidate;
  }
  const lates = pair(offset)
    .flatMap((note, i) => (note ? [note.attack - (asked[i]?.at ?? 0)] : []))
    .sort((a, b) => a - b);
  offset = lates[lates.length >> 1] ?? offset;
  const found = pair(offset);
  const used = new Set(found);
  const marks = asked.map((moment, i): SongMark => {
    if (moment.midis.length === 0) return "free";
    const note = found[i];
    const beat = moment.at + offset;
    if (!note) {
      const other = played.find(
        (each) => !used.has(each) && Math.abs(each.attack - beat) < (reach[i] ?? NEAR),
      );
      if (other) used.add(other);
      return other ? "wrong" : "missed";
    }
    const late = note.attack - beat;
    if (Math.abs(late) > ON_TIME) return late > 0 ? "late" : "early";
    const next = asked[i + 1]?.at ?? Number.POSITIVE_INFINITY;
    const end = moment.end + offset;
    if (next - moment.end > REST && note.end > end + RINGS) return "long";
    const length = moment.end - moment.at;
    if (length > WORTH_HOLDING && note.end - note.attack < HELD * length) return "short";
    return "right";
  });
  const from = (asked[0]?.at ?? 0) + offset - NEAR;
  const to = (asked.at(-1)?.at ?? 0) + offset + NEAR;
  const isFree = ({ attack }: PlayedPluck) =>
    asked.some((each) => each.midis.length === 0 && Math.abs(attack - each.at - offset) < NEAR);
  const extra = played.filter(
    (note) => !used.has(note) && note.attack > from && note.attack < to && !isFree(note),
  ).length;
  const judged = marks.filter((mark) => mark !== "free").length;
  const right = marks.filter((mark) => mark === "right").length;
  return {
    marks,
    attacks: found.map((note) => note?.attack ?? null),
    right,
    asked: judged,
    extra,
    delay: offset,
    clean: judged > 0 && right - extra >= CLEAN * judged,
  };
}
