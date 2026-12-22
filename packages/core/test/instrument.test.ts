import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  detectionRange,
  type Instrument,
  midiAt,
  midiToHz,
  type Note,
  parseNote,
  positionsOf,
  stringNumber,
  type Tuning,
} from "../src/index.ts";

const tuning = (...names: string[]): Tuning => ({
  strings: names.map((name) => parseNote(name) as Note),
  a4Hz: 440,
});
const bass = (frets: number): Instrument => ({ kind: "bass", frets, handedness: "right" });

const anyBass = fc.record({
  instrument: fc.record({
    kind: fc.constant("bass" as const),
    frets: fc.integer({ min: 12, max: 36 }),
    handedness: fc.constantFrom("right" as const, "left" as const),
  }),
  tuning: fc
    .array(fc.constantFrom("A0", "B0", "C1", "E1", "Ab1", "D2", "G2", "C3"), {
      minLength: 4,
      maxLength: 6,
    })
    .map((names) => tuning(...names)),
});

describe("instrument", () => {
  it("finds a note a fourth apart on neighbouring strings", () => {
    const e = tuning("E1", "A1", "D2", "G2");
    expect(positionsOf(bass(20), e, 45)).toEqual([
      { string: 0, fret: 17 },
      { string: 1, fret: 12 },
      { string: 2, fret: 7 },
      { string: 3, fret: 2 },
    ]);
  });

  it("separates the dropped string by seven frets", () => {
    const dropD = tuning("D1", "A1", "D2", "G2");
    const [low, next] = positionsOf(bass(20), dropD, 38);
    expect([low, next]).toEqual([
      { string: 0, fret: 12 },
      { string: 1, fret: 5 },
    ]);
  });

  it("numbers strings from the highest", () => {
    const five = tuning("B0", "E1", "A1", "D2", "G2");
    expect([stringNumber(five, 0), stringNumber(five, 4)]).toEqual([5, 1]);
  });

  it("positionsOf returns exactly the positions that play the note", () => {
    fc.assert(
      fc.property(anyBass, fc.integer({ min: 15, max: 90 }), ({ instrument, tuning }, midi) => {
        const expected = tuning.strings.flatMap((_, string) =>
          Array.from({ length: instrument.frets + 1 }, (_, fret) => ({ string, fret })).filter(
            (position) => midiAt(instrument, tuning, position) === midi,
          ),
        );
        expect(positionsOf(instrument, tuning, midi)).toEqual(expected);
      }),
    );
  });

  it("the detection range covers the whole neck", () => {
    fc.assert(
      fc.property(anyBass, ({ instrument, tuning }) => {
        const { min, max } = detectionRange(instrument, tuning);
        for (const open of tuning.strings) {
          expect(midiToHz(open.midi)).toBeGreaterThan(min);
          expect(midiToHz(open.midi + instrument.frets)).toBeLessThan(max);
        }
      }),
    );
  });

  it.each([
    { string: -1, fret: 0 },
    { string: 4, fret: 0 },
    { string: 0, fret: -1 },
    { string: 0, fret: 21 },
    { string: 0, fret: 1.5 },
  ])("rejects $string:$fret", (position) => {
    expect(midiAt(bass(20), tuning("E1", "A1", "D2", "G2"), position)).toBeNull();
  });
});
