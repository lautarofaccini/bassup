import { type Module, patternName, tuningsFor } from "@bassup/content";
import {
  type ChordKind,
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

export const moduleName = (id: Module): string =>
  (settings.instrument === "guitar" ? t().guitarModules[id] : undefined) ?? t().modules[id];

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
  tuningsFor(settings.instrument)
    .filter(({ strings }) => count === undefined || strings.length === count)
    .map(
      ({ id, name, strings }) =>
        [id, `${name[settings.language]}: ${strings.map(shortName).join(" ")}`] as const,
    );

export const noteName = (midi: number) =>
  pitchClassName(pitchClassOf(midi), settings.notation, settings.spelling);

/** "Am7", or "A#7/Bb7 (La#7/Sib7)" */
export const chordTitle = (root: number, chord: string) =>
  noteName(root).replace(/[A-Z][a-z]*#?/g, `$&${chord}`);

/** "Major scale from G", or the string to play on. */
export function stepTitle(
  { string, pattern, root, prompt, chord, slot }: Step,
  solved = false,
): string {
  if (prompt === "strum") return t().strumIt;
  if (chord !== null && root !== null) return chordTitle(root, chord);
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
  { prompt, pitchClass, semitones, shape, rehearsal }: Step,
  solved: boolean,
  sounding: boolean,
): string {
  if (shape) return chordTitle(shape.root, shape.chord);
  if (solved || prompt === "note") return noteName(pitchClass);
  // It was just learned: what is asked is where it is.
  if (rehearsal && prompt !== "theory" && prompt !== "ear") return noteName(pitchClass);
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
export function spokenStep({ string, pitchClass, pattern, root, chord }: Step): string {
  if (chord !== null && root !== null) {
    return `${spokenNote(root)} ${t().chordKinds[chord as ChordKind] ?? ""}`;
  }
  if (pattern !== null && root !== null) {
    return t().from(patternName(pattern)?.[settings.language] ?? "", spokenNote(root));
  }
  const note = spokenNote(pitchClass);
  return string === null ? note : `${t().spokenString(stringNumber(tuning(), string))}, ${note}`;
}

/** Groups the answers in the summary. */
export function stepName({ string, pitchClass, pattern, semitones, shape }: Step): string {
  if (shape) return chordTitle(shape.root, shape.chord);
  if (pattern !== null) {
    return `${patternName(pattern)?.[settings.language]}: ${degreeName(semitones ?? 0)}`;
  }
  const note = noteName(pitchClass);
  return string === null ? note : `${stringName(string)}, ${note}`;
}
