import { expect, test } from "vitest";
import { pitchClassName, respell } from "../src/index.ts";

test("the accidentals are written as the player reads them", () => {
  expect(pitchClassName(10, "both", "sharp")).toBe("A# (La#)");
  expect(pitchClassName(10, "latin", "flat")).toBe("Sib");
  expect(pitchClassName(0, "american", "flat")).toBe("C");
  expect(respell("Bb", "sharp")).toBe("A#");
  expect(respell("Bb", "both")).toBe("Bb");
  expect(respell("E", "sharp")).toBe("E");
});
