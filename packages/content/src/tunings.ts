import { INSTRUMENTS, type InstrumentKind, parseNote } from "@bassup/core";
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

/** How many strings each instrument may have. */
export const STRING_COUNTS: Record<InstrumentKind, readonly number[]> = {
  bass: [4, 5, 6],
  guitar: [6, 7],
};

/** Open strings from lowest to highest, as text. Also validates user tunings. */
export const tuningStrings = v.pipe(v.array(note), v.minLength(4), v.maxLength(7));

export const tuningLibrarySchema = v.pipe(
  v.array(
    v.pipe(
      v.strictObject({
        id: v.pipe(v.string(), v.regex(/^(bass|guitar)-\d(-[a-z]+)+$/)),
        name: localized,
        strings: tuningStrings,
      }),
      v.check(({ id, strings }) => {
        const kind = INSTRUMENTS.find((each) => id.startsWith(`${each}-${strings.length}-`));
        return kind !== undefined && STRING_COUNTS[kind].includes(strings.length);
      }, "The id says the instrument and how many strings it has"),
    ),
  ),
  v.check((list) => new Set(list.map((t) => t.id)).size === list.length, "Duplicate tuning id"),
);

export type LibraryTuning = v.InferOutput<typeof tuningLibrarySchema>[number];

export const tuningLibrary: readonly LibraryTuning[] = v.parse(tuningLibrarySchema, data);

/** Those of an instrument. The first one is the usual. */
export const tuningsFor = (instrument: InstrumentKind): LibraryTuning[] =>
  tuningLibrary.filter(({ id }) => id.startsWith(`${instrument}-`));
