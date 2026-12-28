import { type ExerciseSpec, REACHES, type Sequence } from "@bassup/core";
import * as v from "valibot";
import { chordLibrary } from "./chords.ts";
import exercises from "./exercises.json" with { type: "json" };
import { localized } from "./localized.ts";
import patterns from "./patterns.json" with { type: "json" };

export const MODULES = [
  "fretboard",
  "intervals",
  "scales",
  "chords",
  "changes",
  "theory",
  "ear",
  "tempo",
  "technique",
  "speed",
  "lines",
] as const;
export type Module = (typeof MODULES)[number];

const fret = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(24));
const distance = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(24));
export const finger = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(4));
const ascending = v.check((list: number[]) => list.every((x, i) => x > (list[i - 1] ?? -1)));

const patternNames = v.parse(v.record(v.string(), localized), patterns);

const pattern = v.strictObject({
  id: v.pipe(
    v.string(),
    v.check((id) => id in patternNames, "Pattern without a name"),
  ),
  semitones: v.pipe(v.array(distance), v.minLength(1), ascending),
});

const shape = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const found = chordLibrary.find(({ id }) => id === dataset.value);
    if (found) return found;
    addIssue({ message: `Unknown chord: ${dataset.value}` });
    return NEVER;
  }),
);

const lineBar = v.strictObject({
  root: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(11)),
  chord: v.nullable(v.picklist(["", "m", "7", "m7", "maj7"])),
  notes: v.pipe(
    v.array(v.nullable(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(16)))),
    v.check((notes) => notes.some((note) => note !== null), "An empty bar"),
  ),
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
      notesPerBeat: v.picklist([1, 2, 3, 4]),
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
        /** All of them have to be as loud. */
        even: v.optional(v.boolean()),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("rhythm"),
        /** The pulse is measured from the notes: a figure has to start on it. */
        figures: v.pipe(v.array(v.pipe(v.string(), v.regex(/^x[x-]*$/))), v.minLength(1)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("line"),
        bars: v.pipe(v.array(lineBar), v.minLength(1)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("fingers"),
        orders: v.pipe(v.array(v.pipe(v.array(finger), v.minLength(2))), v.minLength(1)),
        fret: v.pipe(fret, v.minValue(1)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("legato"),
        /** The first one has to be plucked. */
        notes: v.pipe(
          v.array(
            v.strictObject({
              fret: v.pipe(fret, v.minValue(1)),
              finger,
              how: v.optional(v.picklist(["hammer", "pull", "slide", "bend", "vibrato"])),
            }),
          ),
          v.minLength(1),
          v.check(
            ([first]) => !["hammer", "pull", "slide"].includes(first?.how ?? ""),
            "Nothing to come from",
          ),
        ),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("chords"),
        shapes: v.pipe(v.array(shape), v.minLength(1)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("changes"),
        progressions: v.pipe(v.array(v.pipe(v.array(shape), v.minLength(2))), v.minLength(1)),
        /** A whole bar, for each chord. */
        figure: v.pipe(v.string(), v.regex(/^x[x-]*$/)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("arpeggios"),
        progressions: v.pipe(v.array(v.pipe(v.array(shape), v.minLength(2))), v.minLength(1)),
        /** Every shape has at least three strings. */
        order: v.pipe(
          v.array(v.pipe(v.number(), v.integer(), v.minValue(-3), v.maxValue(2))),
          v.minLength(4),
        ),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("shifts"),
        frets: v.pipe(v.array(v.pipe(fret, v.minValue(1))), v.minLength(2), ascending),
      }),
      v.strictObject({
        ...base,
        kind: v.picklist(["ear", "theory"]),
        patterns: v.pipe(v.array(pattern), v.minLength(1)),
      }),
      v.strictObject({
        ...base,
        kind: v.literal("pattern"),
        patterns: v.pipe(v.array(pattern), v.minLength(1)),
        back: v.optional(v.boolean(), false),
        fromRoot: v.optional(v.boolean(), false),
        reach: v.optional(v.picklist(REACHES)),
        sequence: v.optional(v.picklist(["thirds", "fours"] satisfies Sequence[])),
      }),
    ]),
  ),
  v.check(
    (list) =>
      list.every(
        (each) =>
          each.kind !== "rhythm" ||
          each.figures.every(
            (figure) => figure.length % (4 * (each.tempo?.notesPerBeat ?? 0)) === 0,
          ),
      ),
    "A rhythm needs a tempo and whole bars",
  ),
  v.check(
    (list) =>
      list.every(
        (each) =>
          each.kind !== "line" ||
          each.bars.every(({ notes }) => notes.length === 4 * (each.tempo?.notesPerBeat ?? 0)),
      ),
    "A line needs a tempo and whole bars",
  ),
  v.check(
    (list) =>
      list.every(
        (each) =>
          each.kind !== "changes" || each.figure.length === 4 * (each.tempo?.notesPerBeat ?? 0),
      ),
    "The changes need a tempo and a whole bar",
  ),
  v.check(
    (list) =>
      list.every(
        (each) =>
          each.kind !== "arpeggios" || each.order.length === 4 * (each.tempo?.notesPerBeat ?? 0),
      ),
    "The arpeggios need a tempo and a whole bar",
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
  readonly tempo?: { readonly bpm: number; readonly notesPerBeat: 1 | 2 | 3 | 4 } | undefined;
}
export type Exercise = ExerciseInfo & ExerciseSpec;

export const exerciseLibrary: readonly Exercise[] = v.parse(exerciseLibrarySchema, exercises);

export const patternName = (id: string) => patternNames[id];
