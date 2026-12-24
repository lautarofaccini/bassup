import { patternName } from "@bassup/content";
import {
  degreeName,
  type Note,
  pitchClassName,
  pitchClassOf,
  type Step,
  stringNumber,
  writeName,
} from "@bassup/core";
import { settings, t, tuning } from "./settings.ts";

export function stringName(string: number): string {
  const open = tuning().strings[string];
  if (!open) return "";
  const name = writeName(open.letter + open.accidental, settings.notation);
  return t().string(name, stringNumber(tuning(), string));
}

/** Where two names do not fit. */
export const shortName = ({ letter, accidental }: Pick<Note, "letter" | "accidental">) =>
  writeName(letter + accidental, settings.notation === "latin" ? "latin" : "american");

export const noteName = (midi: number) => pitchClassName(pitchClassOf(midi), settings.notation);

/** "Major scale from G", or the string to play on. */
export function stepTitle(
  { string, pattern, root, prompt, chord, slot }: Step,
  solved = false,
): string {
  if (chord !== null && root !== null) {
    // "A#7/Bb7 (La#7/Sib7)"
    return pitchClassName(root, settings.notation).replace(/[A-Z][a-z]*#?/g, `$&${chord}`);
  }
  if (slot !== null && root !== null) return t().inKey(pitchClassName(root, settings.notation));
  if (prompt === "ear" && !solved && root !== null) {
    return t().fromRoot(pitchClassName(root, settings.notation));
  }
  if (pattern !== null && root !== null) {
    const name = patternName(pattern)?.[settings.language] ?? "";
    return t().from(name, pitchClassName(root, settings.notation));
  }
  return string === null ? "" : stringName(string);
}

/** The big text of a question. `solved` when the answer can be seen. */
export function headingOf(
  { prompt, pitchClass, semitones }: Step,
  solved: boolean,
  sounding: boolean,
): string {
  if (solved || prompt === "note") return pitchClassName(pitchClass, settings.notation);
  if (prompt === "theory") return t().whichNote;
  if (prompt === "ear") return sounding ? t().listen : t().repeatIt;
  return prompt === "degree" ? degreeName(semitones ?? 0) : t().next;
}

/** "Do sostenido": how a voice has to say it. */
function spokenNote(pitchClass: number): string {
  const [name = ""] = pitchClassName(
    pitchClass,
    settings.notation === "american" ? "american" : "latin",
  ).split("/");
  return name.replace("#", ` ${t().sharp}`);
}

/** What the voice says when a series starts. */
export function spokenStep({ string, pitchClass, pattern, root }: Step): string {
  if (pattern !== null && root !== null) {
    return t().from(patternName(pattern)?.[settings.language] ?? "", spokenNote(root));
  }
  const note = spokenNote(pitchClass);
  return string === null ? note : `${t().spokenString(stringNumber(tuning(), string))}, ${note}`;
}

/** Groups the answers in the summary. */
export function stepName({ string, pitchClass, pattern, semitones }: Step): string {
  if (pattern !== null) {
    return `${patternName(pattern)?.[settings.language]}: ${degreeName(semitones ?? 0)}`;
  }
  const note = pitchClassName(pitchClass, settings.notation);
  return string === null ? note : `${stringName(string)}, ${note}`;
}
