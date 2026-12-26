import type { ChosenFingers, InstrumentKind, Song } from "@bassup/core";
import type { ReadScore } from "@bassup/scores";
import { settings } from "./settings.ts";
import { createStore } from "./store.ts";

/** A tablature to practise, and where the player was. */
export interface KeptSong {
  readonly id: string;
  readonly profileId: string;
  /** When it was added, in milliseconds. */
  readonly at: number;
  readonly name: string;
  readonly song: Song;
  /** The first ones, all for bass, do not say it. */
  readonly instrument?: InstrumentKind | undefined;
  /** Bars of the section: the second one is left out. */
  readonly from: number;
  readonly to: number;
  /** Part of the written tempo: 100 is all of it. */
  readonly speed: number;
  /** Fingers that the player chose, by where the note is. */
  readonly fingers?: SongFingers | undefined;
}

/** By the names that `fingerKeys` gives to the notes. */
export type SongFingers = Readonly<Record<string, ChosenFingers>>;

export type SongPlace = Pick<KeptSong, "from" | "to" | "speed"> &
  Partial<Pick<KeptSong, "fingers">>;

export const songs = createStore<KeptSong>("bassup-songs", "songs");

/** What fits in the hands at first. */
const SECTION = 4;
const FIRST_SPEED = 70;
export const FULL_SPEED = 100;
/** What a part of the written tempo is, and back. */
export const bpmAt = (speed: number, written: number) => Math.round((written * speed) / FULL_SPEED);
export const speedAt = (bpm: number, written: number) => (FULL_SPEED * bpm) / written;

export const newSong = (
  name: string,
  song: Song,
  { id, profileId, at }: Pick<KeptSong, "id" | "profileId" | "at">,
): KeptSong => {
  // The bass may come in later.
  const first = song.notes[0]?.at ?? 0;
  const from = Math.max(
    0,
    song.bars.findIndex(({ at, beats }) => first < at + beats - 0.001),
  );
  const to = Math.min(song.bars.length, from + SECTION);
  const { instrument } = settings;
  return { id, profileId, at, name, song, instrument, from, to, speed: FIRST_SPEED };
};

/** Much more than any tablature: something else would freeze the app. */
const LARGEST_FILE = 20_000_000;

/** The formats weigh a lot: they are loaded the first time that a file is opened. */
export async function readFile(file: File): Promise<ReadScore | null> {
  if (file.size > LARGEST_FILE) throw new Error("The file is too big");
  const { readScore } = await import("./scores.ts");
  return readScore(new Uint8Array(await file.arrayBuffer()), file.name, settings.instrument);
}
