import * as v from "valibot";
import { exerciseLibrary } from "./exercises.ts";
import lessons from "./lessons.json" with { type: "json" };
import { localized } from "./localized.ts";

/** Longer than this is not read with a bass in the hands. */
const LONGEST = 280;
const short = v.pipe(
  localized,
  v.check(({ es, en }) => Math.max(es.length, en.length) <= LONGEST),
);

/** What an exercise is about, told once for all that share it. */
export const lessonLibrarySchema = v.pipe(
  v.array(
    v.strictObject({
      id: v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/)),
      title: localized,
      text: short,
      exercises: v.pipe(v.array(v.string()), v.minLength(1)),
    }),
  ),
  v.check((list) => {
    const told = list.flatMap(({ exercises }) => exercises).toSorted();
    const all = exerciseLibrary.map(({ id }) => id).toSorted();
    return JSON.stringify(told) === JSON.stringify(all);
  }, "Every exercise needs one lesson"),
);

export type Lesson = v.InferOutput<typeof lessonLibrarySchema>[number];
export const lessonLibrary: readonly Lesson[] = v.parse(lessonLibrarySchema, lessons);

export const lessonOf = (exercise: string): Lesson | undefined =>
  lessonLibrary.find(({ exercises }) => exercises.includes(exercise));
