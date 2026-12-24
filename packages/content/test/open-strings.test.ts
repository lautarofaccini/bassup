import { neckQuestions } from "@bassup/core";
import { expect, test } from "vitest";
import { exerciseLibrary, tuningLibrary } from "../src/index.ts";

test("every tuning practises all its open strings", () => {
  const bass = { kind: "bass", frets: 24, handedness: "right" } as const;
  const neck = exerciseLibrary.find(({ id }) => id === "open-strings")?.neck;
  if (neck?.maxFret === undefined) throw new Error("No open strings");
  for (const { strings } of tuningLibrary) {
    const options = { maxFret: neck.maxFret, accidentals: neck.accidentals ?? false };
    expect(neckQuestions(bass, { strings, a4Hz: 440 }, options)).toHaveLength(strings.length);
  }
});
