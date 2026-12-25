import { patternName, tuningLibrary } from "@bassup/content";
import {
  degreeName,
  type Note,
  pitchClassName,
  pitchClassOf,
  respell,
  type Step,
  stringNumber,
  writeName,
} from "@bassup/core";
import { settings, t, tuning } from "./settings.ts";

type Letter = Pick<Note, "letter" | "accidental">;

/** A note that was written, like those of a tuning. */
export const openName = ({ letter, accidental }: Letter) =>
  writeName(respell(letter + accidental, settings.spelling), settings.notation);

export function stringName(string: number): string {
  const open = tuning().strings[string];
  if (!open) return "";
  return t().string(openName(open), stringNumber(tuning(), string));
}

/** Where two names do not fit. */
export const shortName = ({ letter, accidental }: Letter) =>
  writeName(
    respell(letter + accidental, settings.spelling),
    settings.notation === "latin" ? "latin" : "american",
  );

/** The known tunings with their notes, all or those of a number of strings. */
export const tuningOptions = (count?: number) =>
  tuningLibrary
    .filter(({ strings }) => count === undefined || strings.length === count)
    .map(
      ({ id, name, strings }) =>
        [id, `${name[settings.language]}: ${strings.map(shortName).join(" ")}`] as const,
    );

export const noteName = (midi: number) =>
  pitchClassName(pitchClassOf(midi), settings.notation, settings.spelling);

/** "Major scale from G", or the string to play on. */
export function stepTitle(
  { string, pattern, root, prompt, chord, slot }: Step,
  solved = false,
): string {
  if (chord !== null && root !== null) {
    // "A#7/Bb7 (La#7/Sib7)"
    return noteName(root).replace(/[A-Z][a-z]*#?/g, `$&${chord}`);
  }
  if (slot !== null && root !== null) return t().inKey(noteName(root));
  if (prompt === "ear" && !solved && root !== null) {
    return t().fromRoot(noteName(root));
  }
  if (pattern !== null && root !== null) {
    const name = patternName(pattern)?.[settings.language] ?? "";
    return t().from(name, noteName(root));
  }
  return string === null ? "" : stringName(string);
}

/** The big text of a question. `solved` when the answer can be seen. */
export function headingOf(
  { prompt, pitchClass, semitones }: Step,
  solved: boolean,
  sounding: boolean,
): string {
  if (solved || prompt === "note") return noteName(pitchClass);
  if (prompt === "theory") return t().whichNote;
  if (prompt === "ear") return sounding ? t().listen : t().repeatIt;
  return prompt === "degree" ? degreeName(semitones ?? 0) : t().next;
}

/** "Do sostenido": how a voice has to say it. */
function spokenNote(pitchClass: number): string {
  const [name = ""] = pitchClassName(
    pitchClass,
    settings.notation === "american" ? "american" : "latin",
    settings.spelling,
  ).split("/");
  return name.replace("#", ` ${t().sharp}`).replace("b", ` ${t().flat}`);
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
  const note = noteName(pitchClass);
  return string === null ? note : `${stringName(string)}, ${note}`;
}
