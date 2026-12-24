import { CHORDS, type Chord, type ChordKind } from "@bassup/core";
import * as v from "valibot";
import backings from "./backings.json" with { type: "json" };
import { patternName } from "./exercises.ts";

const id = v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/));
const semitones = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(11));

/** What to improvise over, and with which notes. */
export const backingsSchema = v.strictObject({
  scales: v.array(
    v.strictObject({
      id: v.pipe(
        id,
        v.check((each) => patternName(each) !== undefined, "A scale needs a name"),
      ),
      mode: v.picklist(["major", "minor"]),
      steps: v.pipe(
        v.array(semitones),
        v.check((steps) => steps[0] === 0, "A scale starts on its tonic"),
      ),
    }),
  ),
  progressions: v.array(
    v.strictObject({
      id,
      /** A blues goes with the scales of both. */
      mode: v.picklist(["major", "minor", "blues"]),
      /** One for each bar. */
      chords: v.pipe(
        v.array(
          v.pipe(
            v.strictTuple([semitones, v.picklist(Object.keys(CHORDS) as ChordKind[])]),
            v.transform(([degree, kind]): Chord => ({ degree, kind })),
          ),
        ),
        v.minLength(1),
      ),
    }),
  ),
});

export type Scale = v.InferOutput<typeof backingsSchema>["scales"][number];
export type Progression = v.InferOutput<typeof backingsSchema>["progressions"][number];
export const { scales: scaleLibrary, progressions: progressionLibrary } = v.parse(
  backingsSchema,
  backings,
);

/** Scales that sound well over some chords. */
export const scalesFor = (mode: Progression["mode"]): Scale[] =>
  scaleLibrary.filter((scale) => mode === "blues" || scale.mode === mode);
