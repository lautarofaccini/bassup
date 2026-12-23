import * as v from "valibot";
import { expect, test } from "vitest";
import { exerciseLibrary, learningPath, learningPathSchema } from "../src/index.ts";

test("the path teaches every exercise once", () => {
  const taught = learningPath.flatMap(({ exercises }) => exercises);
  expect(taught.toSorted()).toEqual(exerciseLibrary.map(({ id }) => id).toSorted());
});

test("no unit is all of the same kind", () => {
  for (const unit of learningPath) {
    const modules = unit.exercises.map((id) => exerciseLibrary.find((e) => e.id === id)?.module);
    expect(new Set(modules).size).toBeGreaterThan(1);
  }
});

test("rejects a broken path", () => {
  const unit = { id: "a", name: { es: "a", en: "a" }, exercises: ["octaves", "triads"] };
  const works = (list: unknown[]) => v.safeParse(learningPathSchema, list).success;
  expect(works([unit])).toBe(true);
  expect(works([unit, unit])).toBe(false);
  expect(works([unit, { ...unit, id: "b" }])).toBe(false);
  expect(works([{ ...unit, exercises: ["octaves", "nothing"] }])).toBe(false);
});
