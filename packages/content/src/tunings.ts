import { parseNote } from "@bassup/core";
import * as v from "valibot";
import { localized } from "./localized.ts";
import data from "./tunings.json" with { type: "json" };

const note = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }) => {
    const parsed = parseNote(dataset.value);
    if (parsed) return parsed;
    addIssue({ message: `Invalid note: ${dataset.value}` });
    return NEVER;
  }),
);

/** Open strings from lowest to highest, as text. Also validates user tunings. */
export const tuningStrings = v.pipe(v.array(note), v.minLength(4), v.maxLength(6));

export const tuningLibrarySchema = v.pipe(
  v.array(
    v.strictObject({
      id: v.pipe(v.string(), v.regex(/^bass-[456](-[a-z]+)+$/)),
      name: localized,
      strings: tuningStrings,
    }),
  ),
  v.check((list) => new Set(list.map((t) => t.id)).size === list.length, "Duplicate tuning id"),
);

export type LibraryTuning = v.InferOutput<typeof tuningLibrarySchema>[number];

export const tuningLibrary: readonly LibraryTuning[] = v.parse(tuningLibrarySchema, data);
