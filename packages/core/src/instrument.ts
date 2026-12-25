import type { Note } from "./note.ts";
import { midiToHz } from "./pitch.ts";

export const INSTRUMENTS = ["bass", "guitar"] as const;
export type InstrumentKind = (typeof INSTRUMENTS)[number];

export type Handedness = "right" | "left";

export interface Instrument {
  readonly kind: InstrumentKind;
  readonly frets: number;
  /** Only changes how the neck is drawn, never which note a position plays. */
  readonly handedness: Handedness;
}

export interface Tuning {
  /** Open strings; index 0 is the lowest string. */
  readonly strings: readonly Note[];
  readonly a4Hz: number;
}

export interface Position {
  /** 0 is the lowest string. */
  readonly string: number;
  /** 0 is the open string. */
  readonly fret: number;
}

export interface HzRange {
  readonly min: number;
  readonly max: number;
}

/** Common string number, where 1 is the highest string. */
export function stringNumber(tuning: Tuning, string: number): number {
  return tuning.strings.length - string;
}

/** Midi note at a position, or null when it is outside the neck. */
export function midiAt(
  instrument: Instrument,
  tuning: Tuning,
  { string, fret }: Position,
): number | null {
  const open = tuning.strings[string];
  if (!open || !Number.isInteger(fret) || fret < 0 || fret > instrument.frets) return null;
  return open.midi + fret;
}

/** Every place where a midi note can be played, from the lowest string up. */
export function positionsOf(instrument: Instrument, tuning: Tuning, midi: number): Position[] {
  return tuning.strings.flatMap((open, string) => {
    const fret = midi - open.midi;
    return midiAt(instrument, tuning, { string, fret }) === null ? [] : [{ string, fret }];
  });
}

/** Range the detector has to cover: the whole neck plus one semitone each side. */
export function detectionRange(instrument: Instrument, tuning: Tuning): HzRange {
  const open = tuning.strings.map((note) => note.midi);
  return {
    min: midiToHz(Math.min(...open) - 1, tuning.a4Hz),
    max: midiToHz(Math.max(...open) + instrument.frets + 1, tuning.a4Hz),
  };
}
