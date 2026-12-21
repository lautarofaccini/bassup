import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { formatNote, parseNote } from "../src/index.ts";

describe("note", () => {
  it.each([
    ["A0", 21],
    ["Bb0", 22],
    ["A#0", 22],
    ["B0", 23],
    ["C1", 24],
    ["Cb1", 23],
    ["E1", 28],
    ["C5", 72],
  ])("%s is midi %i", (text, midi) => {
    expect(parseNote(text)?.midi).toBe(midi);
  });

  it.each(["", "H1", "e1", "E", "Ebb1", "E1 ", "Do1", "C10", "Cb-1"])("rejects %j", (text) => {
    expect(parseNote(text)).toBeNull();
  });

  it("keeps the spelling", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(..."ABCDEFG"),
        fc.constantFrom("", "#", "b"),
        fc.integer({ min: 0, max: 8 }),
        (letter, accidental, octave) => {
          const text = `${letter}${accidental}${octave}`;
          const note = parseNote(text);
          expect(note && formatNote(note)).toBe(text);
        },
      ),
    );
  });
});
