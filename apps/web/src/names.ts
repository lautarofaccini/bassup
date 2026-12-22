import { patternName } from "@bassup/content";
import {
  degreeName,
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

export const noteName = (midi: number) => pitchClassName(pitchClassOf(midi), settings.notation);

/** "Major scale from G", or the string to play on. */
export function stepTitle({ string, pattern, root }: Step): string {
  if (pattern !== null && root !== null) {
    const name = patternName(pattern)?.[settings.language] ?? "";
    return t().from(name, pitchClassName(root, settings.notation));
  }
  return string === null ? "" : stringName(string);
}

/** Groups the answers in the summary. */
export function stepName({ string, pitchClass, pattern, semitones }: Step): string {
  if (pattern !== null) {
    return `${patternName(pattern)?.[settings.language]}: ${degreeName(semitones ?? 0)}`;
  }
  const note = pitchClassName(pitchClass, settings.notation);
  return string === null ? note : `${stringName(string)}, ${note}`;
}
