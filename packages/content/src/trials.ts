import { INSTRUMENTS } from "@bassup/core";
import * as v from "valibot";
import { exerciseLibrary } from "./exercises.ts";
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
      string: v.pipe(v.number(), v.integer(), v.minValue(-2), v.maxValue(5)),
      fret: index,
      /** Where a slide ends. */
      to: v.optional(index),
      how: v.picklist(["pluck", "hammer", "pull", "slide", "bend", "tap", "mute", "slap"]),
    }),
  ),
  v.minLength(1),
);

const uniqueIds = <T extends { id: string }>(message: string) =>
  v.check<T[], string>(
    (list) => new Set(list.map((each) => each.id)).size === list.length,
    message,
  );

/**
 * What the test mode asks besides every exercise. Remove what was already answered: it has to
 * be measured with a real instrument.
 */
export const trialsSchema = v.strictObject({
  /** How to play an exercise wrong, to know whether the app notices. */
  mistakes: v.pipe(
    v.record(id, localized),
    v.check(
      (all) => Object.keys(all).every((key) => exerciseLibrary.some((each) => each.id === key)),
      "A mistake needs its exercise",
    ),
  ),
  /** Techniques without an exercise. */
  parts: v.pipe(
    v.array(
      v.strictObject({
        id,
        /** Without one, for all of them. */
        instrument: v.optional(v.picklist(INSTRUMENTS)),
        seconds: count,
        expected: count,
        name: localized,
        say: localized,
        example,
      }),
    ),
    uniqueIds("Duplicate part"),
  ),
  /** What only the player can tell, with yes or no. */
  questions: v.pipe(
    v.array(v.strictObject({ id, text: localized })),
    uniqueIds("Duplicate question"),
  ),
});

export type TrialPart = v.InferOutput<typeof trialsSchema>["parts"][number];
export type ExampleNote = v.InferOutput<typeof example>[number];
export const trialLibrary = v.parse(trialsSchema, trials);
