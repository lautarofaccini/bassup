import * as v from "valibot";
import { exerciseLibrary } from "./exercises.ts";
import { localized } from "./localized.ts";
import trials from "./trials.json" with { type: "json" };

const id = v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/));
const count = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(60));

const step = v.variant("kind", [
  /** An exercise with metronome, so many times. */
  v.strictObject({
    kind: v.literal("series"),
    id,
    exercise: v.pipe(
      v.string(),
      v.check((name) => exerciseLibrary.some((e) => e.id === name && e.tempo), "Without a tempo"),
    ),
    runs: count,
    say: localized,
  }),
  /** Listens for a while. */
  v.strictObject({ kind: v.literal("play"), id, seconds: count, expected: count, say: localized }),
]);

/** What has to be measured with a real bass. Remove a trial once it is answered. */
export const trialsSchema = v.pipe(
  v.array(
    v.strictObject({
      id,
      /** Raise it to ask for the trial again. */
      version: count,
      name: localized,
      steps: v.pipe(
        v.array(step),
        v.minLength(1),
        v.check((list) => new Set(list.map((each) => each.id)).size === list.length),
      ),
    }),
  ),
  v.check((list) => new Set(list.map((each) => each.id)).size === list.length),
);

export type Trial = v.InferOutput<typeof trialsSchema>[number];
export type TrialStep = Trial["steps"][number];
export const trialLibrary: readonly Trial[] = v.parse(trialsSchema, trials);
