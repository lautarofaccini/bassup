import * as v from "valibot";
import { exerciseLibrary } from "./exercises.ts";
import { localized } from "./localized.ts";
import path from "./path.json" with { type: "json" };

const known = new Set(exerciseLibrary.map(({ id }) => id));

export const learningPathSchema = v.pipe(
  v.array(
    v.strictObject({
      id: v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/)),
      name: localized,
      exercises: v.pipe(
        v.array(
          v.pipe(
            v.string(),
            v.check((id) => known.has(id), "Unknown exercise"),
          ),
        ),
        v.minLength(2),
      ),
    }),
  ),
  v.check((units) => new Set(units.map(({ id }) => id)).size === units.length, "Duplicate unit id"),
  v.check((units) => {
    const all = units.flatMap(({ exercises }) => exercises);
    return new Set(all).size === all.length;
  }, "Exercise in two places"),
);

/** What to learn, in order. Each unit mixes modules, so no day is all the same. */
export const learningPath = v.parse(learningPathSchema, path);
