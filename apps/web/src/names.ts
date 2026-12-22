import {
  type NeckQuestion,
  pitchClassName,
  pitchClassOf,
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

export const questionName = ({ string, pitchClass }: NeckQuestion) =>
  `${stringName(string)}, ${pitchClassName(pitchClass, settings.notation)}`;
