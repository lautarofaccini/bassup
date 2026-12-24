import * as v from "valibot";
import { exerciseLibrary, finger } from "./exercises.ts";
import { localized } from "./localized.ts";
import trials from "./trials.json" with { type: "json" };

const id = v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/));
const count = v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(60));

const index = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(24));

const seconds = v.pipe(v.number(), v.minValue(0), v.maxValue(20));

/** What the hands do, to show it and to play it before the player does. */
const example = v.pipe(
  v.array(
    v.strictObject({
      at: seconds,
      length: seconds,
      /** Counted from the lowest, or below zero from the highest: -1 is the highest. */
      string: v.pipe(v.number(), v.integer(), v.minValue(-2), v.maxValue(1)),
      fret: index,
      /** Where a slide ends. */
      to: v.optional(index),
      how: v.picklist(["pluck", "hammer", "pull", "slide", "bend", "tap"]),
    }),
  ),
  v.minLength(1),
);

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
    name: localized,
    say: localized,
    /** The example lets each note ring until the next one. */
    rings: v.optional(v.boolean(), false),
  }),
  /** Notes with a known string, fret and finger, in front of the camera. */
  v.strictObject({
    kind: v.literal("camera"),
    id,
    positions: v.pipe(
      v.array(v.strictObject({ string: index, fret: v.pipe(index, v.minValue(1)), finger })),
      v.minLength(1),
    ),
    name: localized,
    say: localized,
  }),
  /** Opens the camera and finds the neck. What follows is filmed. */
  v.strictObject({ kind: v.literal("film"), id, name: localized, say: localized }),
  /** Listens for a while. */
  v.strictObject({
    kind: v.literal("play"),
    id,
    seconds: count,
    expected: count,
    name: localized,
    say: localized,
    example,
    /** Listens for the orders given from the bass. */
    orders: v.optional(v.boolean(), false),
  }),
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
export type ExampleNote = v.InferOutput<typeof example>[number];
export const trialLibrary: readonly Trial[] = v.parse(trialsSchema, trials);
