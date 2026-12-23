import * as v from "valibot";
import { expect, test } from "vitest";
import { exerciseLibrary, lessonLibrary, lessonLibrarySchema, lessonOf } from "../src/index.ts";

test("every exercise has one lesson", () => {
  for (const { id } of exerciseLibrary) expect(lessonOf(id)).toBeDefined();
  const works = (list: unknown[]) => v.safeParse(lessonLibrarySchema, list).success;
  expect(works([...lessonLibrary])).toBe(true);
  expect(works(lessonLibrary.slice(1))).toBe(false);
  expect(works([...lessonLibrary, lessonLibrary[0]])).toBe(false);
});
