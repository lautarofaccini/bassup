import * as v from "valibot";
import { expect, test } from "vitest";
import { exerciseLibrary, lessonLibrary, lessonLibrarySchema, lessonOf } from "../src/index.ts";

test("every exercise has one lesson", () => {
  for (const { id } of exerciseLibrary) expect(lessonOf(id, "bass")).toBeDefined();
  expect(lessonOf("same-pitch", "guitar")?.text).not.toBe(lessonOf("same-pitch", "bass")?.text);
  expect(lessonOf("octaves", "guitar")?.title).toEqual(lessonOf("octaves", "bass")?.title);
  const works = (list: unknown[]) => v.safeParse(lessonLibrarySchema, list).success;
  expect(works([...lessonLibrary])).toBe(true);
  expect(works(lessonLibrary.slice(1))).toBe(false);
  expect(works([...lessonLibrary, lessonLibrary[0]])).toBe(false);
});
