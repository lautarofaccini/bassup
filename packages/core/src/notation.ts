export const NOTATIONS = ["american", "latin", "both"] as const;
export type Notation = (typeof NOTATIONS)[number];

/** How to call the notes between two natural ones. */
export const SPELLINGS = ["sharp", "flat", "both"] as const;
export type Spelling = (typeof SPELLINGS)[number];

const LATIN: Readonly<Record<string, string>> = {
  C: "Do",
  D: "Re",
  E: "Mi",
  F: "Fa",
  G: "Sol",
  A: "La",
  B: "Si",
};
/** Both spellings when the note has no natural name. */
const NAMES: readonly (readonly string[])[] = [
  ["C"],
  ["C#", "Db"],
  ["D"],
  ["D#", "Eb"],
  ["E"],
  ["F"],
  ["F#", "Gb"],
  ["G"],
  ["G#", "Ab"],
  ["A"],
  ["A#", "Bb"],
  ["B"],
];

/** Note without octave: 0 is C, 11 is B. */
export type PitchClass = number;

export const pitchClassOf = (midi: number): PitchClass => ((midi % 12) + 12) % 12;

export const isNatural = (pitchClass: PitchClass): boolean => NAMES[pitchClass]?.length === 1;

const toLatin = (name: string) => `${LATIN[name.charAt(0)]}${name.slice(1)}`;

/** Writes one name in the chosen notation: "C", "Do" or "C (Do)". */
export function writeName(name: string, notation: Notation): string {
  if (notation === "american") return name;
  return notation === "latin" ? toLatin(name) : `${name} (${toLatin(name)})`;
}

const spelled = (names: readonly string[], spelling: Spelling) =>
  spelling === "both" || names.length < 2 ? names : [names[spelling === "sharp" ? 0 : 1] ?? ""];

/** One written name with the chosen accidentals: "Bb" is "A#" for who reads sharps. */
export function respell(name: string, spelling: Spelling): string {
  if (spelling === "both") return name;
  const names = NAMES.find((each) => each.includes(name));
  return names ? (spelled(names, spelling)[0] ?? name) : name;
}

export function pitchClassName(
  pitchClass: PitchClass,
  notation: Notation,
  spelling: Spelling = "both",
): string {
  const names = spelled(NAMES[pitchClass] ?? [], spelling);
  const american = names.join("/");
  const latin = names.map(toLatin).join("/");
  if (notation === "american") return american;
  return notation === "latin" ? latin : `${american} (${latin})`;
}
