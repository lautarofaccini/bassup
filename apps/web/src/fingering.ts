import type { Exercise } from "@bassup/content";
import {
  type Fingering,
  type FittedSong,
  fingerKeys,
  fingerSeries,
  fingerSong,
  type PlacedNote,
  type Step,
} from "@bassup/core";
import { settings } from "./settings.ts";
import type { SongFingers } from "./songs.ts";

/** Single notes, in no order: there is nothing for the hands to prepare. */
const LOOSE = new Set(["random", "note", "unison", "ear", "theory"]);
const NOTES_PER_BEAT = 2;

export const fingerOptions = () => ({ rakes: settings.rakes, habits: settings.habits });

/** Comfortable fingers for each step. Without any when the exercise is about something else. */
export function fingersOf(
  exercise: Exercise,
  steps: readonly Step[],
): (step: Step | undefined) => Fingering | undefined {
  const found = new Map<Step, Fingering>();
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
        if (now) found.set(step, now);
      }
    }
  }
  return (step) => step && found.get(step);
}

/** Fingers of a tablature: those that the player chose, and the rest around them. */
export function songFingers(
  song: FittedSong,
  chosen: SongFingers = {},
): ReadonlyMap<PlacedNote, Fingering> {
  const kept = [...fingerKeys(song)].flatMap(([note, { here, alike }]) => {
    const own = chosen[here] ?? chosen[alike];
    return own ? [[note, own] as const] : [];
  });
  return fingerSong(song, fingerOptions(), new Map(kept));
}
