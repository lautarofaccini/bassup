import { expect, test } from "vitest";
import {
  degreeName,
  type ExerciseSpec,
  exerciseSteps,
  type Instrument,
  midiAt,
  parseNote,
  seriesOf,
} from "../src/index.ts";

const tuned = (names: string[]) => ({
  a4Hz: 440,
  strings: names.map((name) => parseNote(name) ?? expect.fail(name)),
});
const TUNINGS = {
  standard: tuned(["E1", "A1", "D2", "G2"]),
  dropC: tuned(["Bb0", "F1", "Bb1", "Eb2"]),
  five: tuned(["B0", "E1", "A1", "D2", "G2"]),
  guitar: tuned(["E2", "A2", "D3", "G3", "B3", "E4"]),
};
const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const major = { id: "major-scale", semitones: [2, 4, 5, 7, 9, 11, 12] };
const minor = { id: "minor-scale", semitones: [2, 3, 5, 7, 8, 10, 12] };
const spec = (more: object): ExerciseSpec => ({
  kind: "pattern",
  patterns: [major],
  back: true,
  fromRoot: false,
  ...more,
});
const seriesIn = (tuning: keyof typeof TUNINGS, more: object) =>
  seriesOf(exerciseSteps(spec(more), bass, TUNINGS[tuning], { maxFret: 12, accidentals: false }));
const show = (series: ReturnType<typeof seriesIn>[number]) =>
  series.map(({ semitones, at: [place] }) => {
    return `${degreeName(semitones ?? 0)}:${place?.string}/${place?.fret}`;
  });

test("a position has every note under the hand, from the lowest one", () => {
  const [first = []] = seriesIn("standard", { reach: "position" });
  expect(show(first.slice(0, 12)).join(" ")).toBe(
    "7:0/7 1:0/8 2:0/10 3:1/7 4:1/8 5:1/10 6:2/7 7:2/9 8:2/10 2:3/7 3:3/9 4:3/10",
  );
  // And back.
  expect(first).toHaveLength(23);
});

test("in any tuning it misses no note, and each one is where it says", () => {
  for (const name of Object.keys(TUNINGS) as (keyof typeof TUNINGS)[]) {
    for (const reach of ["position", "twoOctaves", "string"]) {
      for (const pattern of [major, minor]) {
        const all = seriesIn(name, { reach, patterns: [pattern] });
        expect(all.length, `${name} ${reach}`).toBeGreaterThan(0);
        for (const series of all) {
          const up = series.slice(0, Math.ceil(series.length / 2));
          const midis = up.map(({ at: [place] }) => {
            return (place && midiAt(bass, TUNINGS[name], place)) ?? expect.fail("no place");
          });
          const steps = midis.slice(1).map((midi, i) => midi - (midis[i] ?? 0));
          expect(steps.every((each) => each === 1 || each === 2)).toBe(true);
          up.forEach(({ semitones, pitchClass }, i) => {
            expect((midis[i] ?? 0) % 12).toBe(pitchClass);
            expect((midis[i] ?? 0) - (midis[0] ?? 0)).toBe(
              (semitones ?? 0) - (up[0]?.semitones ?? 0),
            );
          });
        }
      }
    }
  }
});

test("two octaves move the hand as little as they can", () => {
  const [first = []] = seriesIn("standard", { reach: "twoOctaves" });
  expect(first).toHaveLength(29);
  expect(show(first)[14]).toBe("8:3/17");
});

test("a single string goes from the nut to the octave", () => {
  const [low = [], next = []] = seriesIn("standard", { reach: "string" });
  expect(show(low.slice(0, 8)).join(" ")).toBe("3:0/0 4:0/1 5:0/3 6:0/5 7:0/7 1:0/8 2:0/10 3:0/12");
  expect(new Set(next.map(({ at }) => at[0]?.string))).toEqual(new Set([1]));
});

test("a sequence skips notes, or goes in groups", () => {
  const degrees = (sequence: string, back: boolean) =>
    (seriesIn("standard", { sequence, back })[0] ?? [])
      .map(({ semitones }) => degreeName(semitones ?? 0))
      .join(" ");
  expect(degrees("thirds", true)).toBe("1 3 2 4 3 5 4 6 5 7 6 8 6 7 5 6 4 5 3 4 2 3 1");
  expect(degrees("fours", false)).toBe("1 2 3 4 2 3 4 5 3 4 5 6 4 5 6 7 5 6 7 8");
});
