import { type Instrument, midiAt, type Position, type Tuning } from "./instrument.ts";
import { type PitchClass, pitchClassOf } from "./notation.ts";

/** Notes of each kind of chord, in semitones from its root. */
export const CHORDS = {
  "": [0, 4, 7],
  m: [0, 3, 7],
  "7": [0, 4, 7, 10],
  m7: [0, 3, 7, 10],
  maj7: [0, 4, 7, 11],
  dim: [0, 3, 6],
  "5": [0, 7],
} as const satisfies Record<string, readonly number[]>;
export type ChordKind = keyof typeof CHORDS;

export interface Chord {
  /** Semitones from the tonic to the root of the chord. */
  readonly degree: number;
  readonly kind: ChordKind;
}

export const chordRoot = (tonic: PitchClass, { degree }: Chord): PitchClass =>
  pitchClassOf(tonic + degree);

/** The lowest note of a guitar over a bass, E3, and under another guitar, E2. */
export const OVER_BASS = 52;
export const UNDER_GUITAR = 40;
/** The chord from this note up, each note close to the one before. */
export function voicing(tonic: PitchClass, chord: Chord, lowest = OVER_BASS): number[] {
  const root = lowest + pitchClassOf(chordRoot(tonic, chord) - lowest);
  const notes = CHORDS[chord.kind].map((semitones) => root + semitones);
  return [...notes, root + 12].sort((a, b) => a - b);
}

/** Every place of some notes between two frets, with their distance to the tonic. */
export function placesOf(
  instrument: Instrument,
  tuning: Tuning,
  tonic: PitchClass,
  semitones: readonly number[],
  maxFret: number,
): (Position & { readonly semitones: number })[] {
  return tuning.strings.flatMap((_, string) =>
    Array.from({ length: maxFret + 1 }, (_, fret) => fret).flatMap((fret) => {
      const midi = midiAt(instrument, tuning, { string, fret });
      if (midi === null) return [];
      const away = pitchClassOf(midi - tonic);
      return semitones.includes(away) ? [{ string, fret, semitones: away }] : [];
    }),
  );
}
