import * as v from "valibot";
import { expect, test } from "vitest";
import { trialLibrary, trialsSchema } from "../src/trials.ts";

test("rejects a trial that cannot be measured", () => {
  const works = (...steps: unknown[]) =>
    v.safeParse(trialsSchema, [{ id: "a", version: 1, name: { es: "a", en: "a" }, steps }]).success;
  const say = { es: "a", en: "a" };
  const film = { kind: "film", id: "f", name: say, say };
  const position = { string: 0, fret: 1, finger: 1 };
  const camera = { kind: "camera", id: "c", positions: [position], name: say, say };
  expect(works(film, camera)).toBe(true);
  expect(works(film, film)).toBe(false);
  expect(works({ ...camera, positions: [{ ...position, fret: 0 }] })).toBe(false);
  expect(works()).toBe(false);
  expect(trialLibrary.length).toBeGreaterThan(0);
});
