import * as v from "valibot";
import { expect, test } from "vitest";
import { trialLibrary, trialsSchema } from "../src/index.ts";

test("rejects a trial that cannot be measured", () => {
  const works = (...steps: unknown[]) =>
    v.safeParse(trialsSchema, [{ id: "a", version: 1, name: { es: "a", en: "a" }, steps }]).success;
  const say = { es: "a", en: "a" };
  const series = { kind: "series", id: "s", exercise: "tempo-pulse", runs: 2, name: say, say };
  expect(works(series)).toBe(true);
  expect(works(series, series)).toBe(false);
  expect(works({ ...series, exercise: "octaves" })).toBe(false);
  expect(works()).toBe(false);
  expect(trialLibrary.length).toBeGreaterThan(0);
});
