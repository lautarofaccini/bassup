import type { InstrumentKind, TabNote, Tuning } from "@bassup/core";
import { createStore } from "./store.ts";

/** A part of an improvisation that the player chose to keep. */
export interface Clip {
  readonly id: string;
  readonly profileId: string;
  /** When it was played, in milliseconds. */
  readonly at: number;
  readonly name: string;
  /** The first ones, all for bass, do not say it. */
  readonly instrument?: InstrumentKind | undefined;
  readonly bpm: number;
  readonly bars: number;
  readonly notes: readonly TabNote[];
  readonly tuning: Tuning;
  /** WAV. Null when only the tablature was kept. */
  readonly audio: Blob | null;
  /** Second of the audio where the first bar starts. */
  readonly lead: number;
  /** The whole of it: a part cannot be cut out. The first ones have none. */
  readonly film?: Blob | null | undefined;
  /** Second of the film where the first bar starts. */
  readonly filmLead?: number | undefined;
}

export const clips = createStore<Clip>("bassup-clips", "clips");
