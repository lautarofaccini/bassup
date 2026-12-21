import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { hzToMidi, midiToHz } from "../src/index.ts";

describe("pitch", () => {
  it.each([
    ["Bb0", 22, 29.135],
    ["C1", 24, 32.703],
    ["E1", 28, 41.203],
    ["C5", 72, 523.251],
  ])("%s", (_name, midi, hz) => {
    expect(midiToHz(midi)).toBeCloseTo(hz, 2);
  });

  it("round-trips for any note and reference", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 127, noNaN: true }),
        fc.double({ min: 400, max: 480, noNaN: true }),
        (midi, a4) => {
          expect(hzToMidi(midiToHz(midi, a4), a4)).toBeCloseTo(midi, 8);
        },
      ),
    );
  });
});
