import { expect, test } from "vitest";
import { progressionLibrary, scalesFor } from "../src/index.ts";

test("every progression has a scale to play over it", () => {
  expect(new Set(progressionLibrary.map(({ id }) => id)).size).toBe(progressionLibrary.length);
  for (const { mode, chords } of progressionLibrary) {
    expect(chords.length).toBeGreaterThan(0);
    expect(scalesFor(mode).length).toBeGreaterThan(0);
  }
});
