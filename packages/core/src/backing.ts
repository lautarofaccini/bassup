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
} as const satisfies Record<string, readonly number[]>;
export type ChordKind = keyof typeof CHORDS;

export interface Chord {
  /** Semitones from the tonic to the root of the chord. */
  readonly degree: number;
  readonly kind: ChordKind;
}

export const chordRoot = (tonic: PitchClass, { degree }: Chord): PitchClass =>
  pitchClassOf(tonic + degree);

/** A guitar plays it over the bass: from E3 up, each note close to the one before. */
const LOWEST = 52;
export function voicing(tonic: PitchClass, chord: Chord): number[] {
  const root = LOWEST + pitchClassOf(chordRoot(tonic, chord) - LOWEST);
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
