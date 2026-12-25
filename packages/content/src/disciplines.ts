import type { InstrumentKind } from "@bassup/core";
import * as v from "valibot";
import disciplines from "./disciplines.json" with { type: "json" };
import { type Exercise, exerciseLibrary, MODULES } from "./exercises.ts";
import { localized } from "./localized.ts";

const count = v.pipe(v.number(), v.integer(), v.minValue(1));
const moduleOf = new Map(exerciseLibrary.map(({ id, module }) => [id, module]));
const tempoOf = new Map(exerciseLibrary.map(({ id, tempo }) => [id, tempo]));

export const disciplinesSchema = v.pipe(
  v.array(
    v.pipe(
      v.strictObject({
        id: v.picklist(MODULES),
        /** What it is about, as told before evaluating it. */
        measures: localized,
        needs: v.array(v.strictObject({ discipline: v.picklist(MODULES), steps: count })),
        /** From the easiest to the hardest. */
        steps: v.pipe(
          v.array(
            v.strictObject({
              exercise: v.string(),
              bpm: v.optional(v.pipe(count, v.maxValue(200))),
              /** The evaluation asks for it. Passing it covers the ones before. */
              probe: v.optional(v.boolean(), false),
            }),
          ),
          v.minLength(2),
        ),
      }),
      v.check(
        ({ id, steps }) => steps.every(({ exercise }) => moduleOf.get(exercise) === id),
        "Exercise of another discipline",
      ),
      v.check(
        ({ steps }) => steps.every(({ exercise, bpm }) => !bpm || tempoOf.get(exercise)),
        "A tempo needs a metronome",
      ),
    ),
  ),
  v.check((list) => new Set(list.map(({ id }) => id)).size === list.length, "Duplicate discipline"),
  v.check(
    // Going back in the list: nothing can wait for itself.
    (list) =>
      list.every(({ needs }, i) =>
        needs.every(({ discipline, steps }) => {
          const before = list.slice(0, i).find(({ id }) => id === discipline);
          return before !== undefined && before.steps.length >= steps;
        }),
      ),
    "It needs something that comes later",
  ),
);

export type DisciplineInfo = v.InferOutput<typeof disciplinesSchema>[number];

/** What there is to be good at with each instrument. Each one has a level of its own. */
export const disciplineLibrary: Record<InstrumentKind, readonly DisciplineInfo[]> = v.parse(
  v.strictObject({ bass: disciplinesSchema, guitar: disciplinesSchema }),
  disciplines,
);

/** The exercises that an instrument has in its path. */
export function exercisesFor(instrument: InstrumentKind): Exercise[] {
  const taught = new Set(
    disciplineLibrary[instrument].flatMap(({ steps }) => steps.map(({ exercise }) => exercise)),
  );
  return exerciseLibrary.filter(({ id }) => taught.has(id));
}
