const SEMITONES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as const;

export type Letter = keyof typeof SEMITONES;
export type Accidental = "" | "#" | "b";

/** A written note. Eb1 and D#1 share the same midi but are different notes. */
export interface Note {
  readonly letter: Letter;
  readonly accidental: Accidental;
  readonly octave: number;
  readonly midi: number;
}

/** Parses scientific notation such as "Bb0" or "F#2". */
export function parseNote(text: string): Note | null {
  const match = /^([A-G])([#b]?)(-1|\d)$/.exec(text);
  if (!match) return null;
  const letter = match[1] as Letter;
  const accidental = match[2] as Accidental;
  const octave = Number(match[3]);
  const shift = accidental === "#" ? 1 : accidental === "b" ? -1 : 0;
  const midi = 12 * (octave + 1) + SEMITONES[letter] + shift;
  return midi < 0 || midi > 127 ? null : { letter, accidental, octave, midi };
}

export function formatNote({ letter, accidental, octave }: Note): string {
  return `${letter}${accidental}${octave}`;
}
