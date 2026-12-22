import { detectionRange, formatNote } from "@bassup/core";
import * as v from "valibot";
import { describe, expect, it } from "vitest";
import { tuningLibrary, tuningLibrarySchema, tuningStrings } from "../src/index.ts";

const notes = (id: string) =>
  tuningLibrary
    .find((t) => t.id === id)
    ?.strings.map(formatNote)
    .join(" ");

describe("tuning library", () => {
  it.each([
    ["bass-4-e", "E1 A1 D2 G2"],
    ["bass-4-e-drop-d", "D1 A1 D2 G2"],
    ["bass-4-eb", "Eb1 Ab1 Db2 Gb2"],
    ["bass-4-eb-drop-db", "Db1 Ab1 Db2 Gb2"],
    ["bass-4-c", "C1 F1 Bb1 Eb2"],
    ["bass-4-c-drop-bb", "Bb0 F1 Bb1 Eb2"],
  ])("has the pilot tuning %s", (id, expected) => {
    expect(notes(id)).toBe(expected);
  });

  it("covers basses with 4, 5 and 6 strings", () => {
    expect(new Set(tuningLibrary.map((t) => t.strings.length))).toEqual(new Set([4, 5, 6]));
  });

  it.each(tuningLibrary)("$id is consistent", ({ id, strings }) => {
    expect(id.startsWith(`bass-${strings.length}-`)).toBe(true);
    const midi = strings.map((s) => s.midi);
    expect(midi).toEqual([...midi].sort((a, b) => a - b));
    // Two periods must fit in the 4096-sample window (ADR 0001).
    const { min } = detectionRange(
      { kind: "bass", frets: 24, handedness: "right" },
      { strings, a4Hz: 440 },
    );
    expect((48000 / min) * 2).toBeLessThanOrEqual(4096);
  });
});

describe("validation", () => {
  it.each([
    [["E1", "A1", "D2"]],
    [["E1", "A1", "D2", "H2"]],
    [["B0", "E1", "A1", "D2", "G2", "C3", "F3"]],
  ])("rejects custom strings %j", (strings) => {
    expect(v.safeParse(tuningStrings, strings).success).toBe(false);
  });

  it("rejects duplicate ids", () => {
    const one = { id: "bass-4-x", name: { es: "x", en: "x" }, strings: ["E1", "A1", "D2", "G2"] };
    expect(v.safeParse(tuningLibrarySchema, [one, one]).success).toBe(false);
  });
});
