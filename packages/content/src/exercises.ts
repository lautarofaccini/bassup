import type { ExerciseSpec } from "@bassup/core";
import * as v from "valibot";
import exercises from "./exercises.json" with { type: "json" };
import { localized } from "./localized.ts";
import patterns from "./patterns.json" with { type: "json" };

export const MODULES = ["fretboard", "intervals", "scales", "ear", "tempo"] as const;
export type Module = (typeof MODULES)[number];

const fret = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(24));
const distance = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(24));
const ascending = v.check((list: number[]) => list.every((x, i) => x > (list[i - 1] ?? -1)));

const patternNames = v.parse(v.record(v.string(), localized), patterns);

const pattern = v.strictObject({
  id: v.pipe(
    v.string(),
    v.check((id) => id in patternNames, "Pattern without a name"),
  ),
  semitones: v.pipe(v.array(distance), v.minLength(1), ascending),
});

const base = {
  id: v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/)),
  module: v.picklist(MODULES),
  name: localized,
  /** Easier or harder than what the player chose for the neck. */
  neck: v.optional(
    v.strictObject({ maxFret: v.optional(fret), accidentals: v.optional(v.boolean()) }),
  ),
  /** Played with a metronome. The player starts here and speeds up. */
  tempo: v.optional(
    v.strictObject({
      bpm: v.pipe(v.number(), v.integer(), v.minValue(40), v.maxValue(200)),
      notesPerBeat: v.picklist([1, 2]),
    }),
  ),
};

export const exerciseLibrarySchema = v.pipe(
  v.array(
    v.variant("kind", [
      v.strictObject({
        ...base,
        kind: v.picklist(["random", "note", "openStrings", "unison", "chromatic"]),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("frets"),
        frets: v.pipe(v.array(fret), v.minLength(1), ascending),
      }),
      v.strictObject({ ...base, kind: v.literal("cycle"), semitones: v.picklist([5, 7]) }),
      v.strictObject({
        ...base,
        kind: v.literal("pulse"),
        notes: v.pipe(v.number(), v.integer(), v.minValue(4), v.maxValue(32)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("ear"),
        patterns: v.pipe(v.array(pattern), v.minLength(1)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("pattern"),
        patterns: v.pipe(v.array(pattern), v.minLength(1)),
        back: v.optional(v.boolean(), false),
        fromRoot: v.optional(v.boolean(), false),
      }),
    ]),
  ),
  v.check((list) => new Set(list.map((e) => e.id)).size === list.length, "Duplicate exercise id"),
);

export interface ExerciseInfo {
  readonly id: string;
  readonly module: Module;
  readonly name: v.InferOutput<typeof localized>;
  readonly neck?:
    | { readonly maxFret?: number | undefined; readonly accidentals?: boolean | undefined }
    | undefined;
  readonly tempo?: { readonly bpm: number; readonly notesPerBeat: 1 | 2 } | undefined;
}
export type Exercise = ExerciseInfo & ExerciseSpec;

export const exerciseLibrary: readonly Exercise[] = v.parse(exerciseLibrarySchema, exercises);

export const patternName = (id: string) => patternNames[id];
