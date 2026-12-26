import * as v from "valibot";
import { expect, test } from "vitest";
import { trialLibrary, trialsSchema } from "../src/trials.ts";

test("rejects what cannot be tested", () => {
  const works = (change: object) =>
    v.safeParse(trialsSchema, { mistakes: {}, parts: [], questions: [], ...change }).success;
  const say = { es: "a", en: "a" };
  const example = [{ at: 0, length: 1, string: -1, fret: 5, how: "tap" }];
  const part = { id: "a", seconds: 5, expected: 2, name: say, say, example };
  expect(works({ parts: [part] })).toBe(true);
  expect(works({ parts: [part, part] })).toBe(false);
  expect(works({ parts: [{ ...part, example: [] }] })).toBe(false);
  expect(works({ mistakes: { vibrato: say } })).toBe(true);
  expect(works({ mistakes: { nothing: say } })).toBe(false);
  expect(works({ questions: [{ id: "a", text: say }] })).toBe(true);
  expect(trialLibrary.parts.length).toBeGreaterThan(0);
});
