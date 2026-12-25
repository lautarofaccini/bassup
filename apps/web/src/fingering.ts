import { chordLibrary, type Exercise } from "@bassup/content";
import {
  DOWN,
  type Finger,
  type Fingering,
  type FittedSong,
  fingerKeys,
  fingerSeries,
  fingerSong,
  type PlacedNote,
  type PluckFinger,
  pickSong,
  type Step,
  strokeAt,
} from "@bassup/core";
import { settings, tuning } from "./settings.ts";
import type { SongFingers } from "./songs.ts";

/** Single notes, in no order: there is nothing for the hands to prepare. */
const LOOSE = new Set(["random", "note", "unison", "ear", "theory"]);
const NOTES_PER_BEAT = 2;
/** Strings of the chords of the library, and of a power chord at least. */
const CHORD_STRINGS = 6;
const TOGETHER = 0.02;

/** What each hand does. */
export interface HandsNow extends Fingering {
  /** The fingers of a whole chord. */
  readonly chord?: readonly number[] | undefined;
}

/** The right hand holds a pick: its numbers are strokes. */
export const usesPick = () => settings.instrument === "guitar" && settings.picks;

/** What the right hand does, as short as it can be written. */
export const pluckSign = (finger: PluckFinger) =>
  settings.instrument === "guitar" ? (finger === DOWN ? "↓" : "↑") : String(finger);

export const fingerOptions = () => ({ rakes: settings.rakes, habits: settings.habits });

/** Comfortable fingers for each step. Without any when the exercise is about something else. */
export function fingersOf(
  exercise: Exercise,
  steps: readonly Step[],
): (step: Step | undefined) => HandsNow | undefined {
  const found = new Map<Step, HandsNow>();
  if (!LOOSE.has(exercise.kind)) {
    const all: Step[][] = [];
    for (const step of steps) {
      if (step.first) all.push([]);
      all.at(-1)?.push(step);
    }
    for (const series of all) {
      const notesPerBeat = exercise.tempo?.notesPerBeat ?? NOTES_PER_BEAT;
      const fingers = fingerSeries(series, notesPerBeat, fingerOptions());
      for (const [i, step] of series.entries()) {
        const now = fingers[i];
        if (!now) continue;
        const { shape } = step;
        const stroke = exercise.kind === "chords" ? DOWN : strokeAt(step.slot ?? i, notesPerBeat);
        if (shape) {
          const chord = [...new Set(shape.fingers.filter((finger) => finger !== null))];
          found.set(step, { left: null, right: stroke, chord });
        } else if (exercise.kind === "arpeggios") {
          // The whole chord stays pressed.
          const held = step.around.flatMap(({ finger }) => finger ?? []);
          const right = settings.picks ? stroke : null;
          found.set(step, { left: null, right, chord: [...new Set(held)] });
        } else if (settings.instrument === "guitar") {
          const left = step.rings ? ((step.finger ?? 0) as Finger | 0) : now.left;
          found.set(step, { left, right: settings.picks ? stroke : null });
        } else found.set(step, now);
      }
    }
  }
  return (step) => step && found.get(step);
}

/** The fingers of a known chord, by string. */
function chordFingers(notes: readonly PlacedNote[]): Map<PlacedNote, Finger> | null {
  const extra = tuning().strings.length - CHORD_STRINGS;
  const known = chordLibrary.find(({ frets }) =>
    notes.every(({ string, fret }) => fret !== null && frets[string - extra] === fret),
  );
  if (!known) return null;
  return new Map(
    notes.flatMap((note) => {
      const finger = known.fingers[note.string - extra];
      return finger ? [[note, finger as Finger] as const] : [];
    }),
  );
}

/** Fingers of a tablature: those that the player chose, and the rest around them. */
export function songFingers(
  song: FittedSong,
  chosen: SongFingers = {},
): ReadonlyMap<PlacedNote, Fingering> {
  const kept = new Map(
    [...fingerKeys(song)].flatMap(([note, { here, alike }]) => {
      const own = chosen[here] ?? chosen[alike];
      return own ? [[note, own] as const] : [];
    }),
  );
  const found = fingerSong(song, fingerOptions(), kept);
  if (settings.instrument !== "guitar") return found;
  const strokes = pickSong(song);
  const at = new Map<number, PlacedNote[]>();
  for (const note of song.notes) {
    const moment = Math.round(note.at / TOGETHER);
    at.set(moment, [...(at.get(moment) ?? []), note]);
  }
  for (const notes of at.values()) {
    const chord = notes.length > 1 ? chordFingers(notes) : null;
    for (const [i, note] of notes.entries()) {
      const own = kept.get(note);
      const open = note.fret === 0 ? 0 : null;
      const left = notes.length > 1 ? (chord?.get(note) ?? open) : (found.get(note)?.left ?? null);
      // All its strings go with the same stroke.
      const right = i === 0 && settings.picks ? (strokes.get(note) ?? null) : null;
      found.set(note, { left: own?.left ?? left, right: own?.right ?? right });
    }
  }
  return found;
}
