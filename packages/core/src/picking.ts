import type { PluckFinger } from "./plucking.ts";
import type { PlacedNote, SongBar } from "./song.ts";

/** A pick goes down or up. They take the place of the two fingers of a bass. */
export const DOWN: PluckFinger = 1;
export const UP: PluckFinger = 2;

const NEAR = 0.01;

/** The hand never stops: down on the beat and up between two, also over a rest. */
export const strokeAt = (place: number, notesPerBeat: number): PluckFinger =>
  notesPerBeat > 1 && place % 2 === 1 ? UP : DOWN;

/** How many places the beat of a bar has: 2 is an eighth note. Triplets have 3. */
function placesIn(notes: readonly PlacedNote[], start: number): number {
  const fits = (places: number) =>
    notes.every(({ at }) => {
      const place = (at - start) * places;
      return Math.abs(place - Math.round(place)) < NEAR * places;
    });
  return [2, 3, 4, 6].find(fits) ?? 4;
}

/** How a pick plays each note of a song. What the left hand makes sound has no stroke. */
export function pickSong({
  bars,
  notes,
}: {
  readonly bars: readonly SongBar[];
  readonly notes: readonly PlacedNote[];
}): Map<PlacedNote, PluckFinger> {
  return new Map(
    bars.flatMap(({ at: start, beats }) => {
      const inside = notes.filter(({ at }) => at >= start - 0.001 && at < start + beats - 0.001);
      const places = placesIn(inside, start);
      return inside
        .filter(({ how }) => how === undefined || how === "bend" || how === "vibrato")
        .map((note) => [note, strokeAt(Math.round((note.at - start) * places), places)] as const);
    }),
  );
}
