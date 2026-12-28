import { expect, test } from "vitest";
import {
  degreeName,
  type ExerciseSpec,
  exerciseSteps,
  hasSteps,
  type Instrument,
  judgeStep,
  mayBeHarmonic,
  midiAt,
  type NeckOptions,
  parseNote,
  pitchClassName,
  type Step,
  type Tuning,
} from "../src/index.ts";

const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const tuning = (...names: string[]): Tuning => ({
  a4Hz: 440,
  strings: names.map((name) => parseNote(name) ?? expect.fail(name)),
});
const standard = tuning("E1", "A1", "D2", "G2");
const cDrop = tuning("Bb0", "F1", "Bb1", "Eb2");
const fiveStrings = tuning("B0", "E1", "A1", "D2", "G2");
const all: NeckOptions = { maxFret: 12, accidentals: false };

const MAJOR = [2, 4, 5, 7, 9, 11, 12];
const pattern = (semitones: number[], more = {}): ExerciseSpec => ({
  kind: "pattern",
  patterns: [{ id: "p", semitones }],
  back: false,
  fromRoot: false,
  ...more,
});
const steps = (spec: ExerciseSpec, options = all, tuned = standard) =>
  exerciseSteps(spec, bass, tuned, options);
const name = (step: Step) => pitchClassName(step.pitchClass, "american");
const spot = ({ at }: Step) => at.map(({ string, fret }) => `${string}/${fret}`).join();
/** The first run, with help. */
const firstRun = (list: Step[]) => list.slice(0, list.findIndex((step) => step.last) + 1);

const SPECS: ExerciseSpec[] = [
  { kind: "note" },
  { kind: "openStrings" },
  { kind: "unison" },
  { kind: "frets", frets: [3, 5, 7, 9, 12] },
  { kind: "chromatic" },
  { kind: "cycle", semitones: 5 },
  pattern([12]),
  {
    kind: "ear",
    patterns: [
      { id: "p", semitones: [4] },
      { id: "q", semitones: [12] },
    ],
  },
  { kind: "pulse", notes: 8 },
  pattern([4, 7, 11], { back: true }),
  pattern(MAJOR, { back: true }),
  pattern(MAJOR, { fromRoot: true }),
];

test("a scale goes up and back without moving the hand", () => {
  const onlyG = { ...all, skippedNotes: [0, 2, 4, 5, 9, 11] };
  const run = firstRun(steps(pattern(MAJOR, { back: true }), onlyG));
  expect(run.map(name).join(" ")).toBe("G A B C D E F#/Gb G F#/Gb E D C B A G");
  expect(run.slice(0, 8).map(spot).join(" ")).toBe("0/3 0/5 1/2 1/3 1/5 2/2 2/4 2/5");
});

test("a scale can go back to the root before each note", () => {
  const run = firstRun(steps(pattern([2, 4], { fromRoot: true })));
  expect(run.map((step) => degreeName(step.semitones ?? 0)).join(" ")).toBe("1 2 1 3");
});

test("the open strings go from neighbors to larger jumps", () => {
  const list = steps({ kind: "openStrings" }).filter((step) => step.guided);
  expect(list.map(name).join("")).toBe("EADGDAE" + "EDAGADE" + "EGE");
});

test("the same pitch is asked on both strings", () => {
  const list = steps({ kind: "unison" }).slice(0, 4);
  expect(list.map(spot).join(" ")).toBe("0/5 1/0 0/7 1/2");
  expect(list[0]?.midi).toBe(list[1]?.midi);
});

test("a cycle goes through the twelve notes and comes back", () => {
  const run = firstRun(steps({ kind: "cycle", semitones: 7 }));
  expect(run).toHaveLength(13);
  expect(new Set(run.map((step) => step.pitchClass)).size).toBe(12);
  expect(run.slice(0, 4).map(name).join("")).toBe("CGDA");
});

test("every example is right, in any tuning and with fewer strings", () => {
  for (const tuned of [standard, cDrop, fiveStrings]) {
    for (const skippedStrings of [[], [1], [1, 2, 3, 4]]) {
      for (const spec of SPECS) {
        let root: number | null = null;
        for (const step of steps(spec, { ...all, accidentals: true, skippedStrings }, tuned)) {
          if (step.first) root = null;
          expect(step.at.length).toBeGreaterThan(0);
          for (const at of step.at) {
            expect(skippedStrings).not.toContain(at.string);
            const midi = midiAt(bass, tuned, at) ?? expect.fail("outside the neck");
            expect(judgeStep(bass, tuned, step, midi, root)).toBe("right");
            if (step.semitones !== null) root ??= midi - step.semitones;
          }
        }
      }
    }
  }
});

test("without muting, the same pitch is never asked twice in a row", () => {
  for (const spec of SPECS.filter(({ kind }) => kind !== "pulse")) {
    const list = steps(spec, { ...all, accidentals: true });
    list.forEach((step, i) => {
      const next = list[i + 1];
      if (step.last || !next) return;
      expect(`${step.pitchClass} ${step.semitones}`).not.toBe(
        `${next.pitchClass} ${next.semitones}`,
      );
    });
  }
});

test("the root may be in any octave, and the rest follows it", () => {
  const [root, fifth] = steps(pattern([7])) as [Step, Step];
  expect(judgeStep(bass, standard, root, 36, null)).toBe("right");
  expect(judgeStep(bass, standard, root, 48, null)).toBe("right");
  expect(judgeStep(bass, standard, fifth, 43, 36)).toBe("right");
  // The root may have been heard an octave away: what is shown is right.
  expect(judgeStep(bass, standard, fifth, 43, 48)).toBe("right");
  expect(judgeStep(bass, standard, { ...fifth, guided: false }, 43, 48)).toBe("wrong_octave");
  expect(judgeStep(bass, standard, fifth, 41, 36)).toBe("wrong_note");
});

test("a harmonic of the asked note is not taken as a mistake", () => {
  const low = steps({ kind: "openStrings" })[0] ?? expect.fail("no steps");
  // E1 on a phone looks like B2.
  expect(mayBeHarmonic(bass, standard, low, 47)).toBe(true);
  for (const wrong of [27, 29, 33, 40]) {
    expect(mayBeHarmonic(bass, standard, low, wrong)).toBe(false);
  }
});

test("tells when nothing is left to play", () => {
  const none = { ...all, skippedStrings: [0, 1, 2, 3] };
  for (const spec of [...SPECS, { kind: "random" } as const]) {
    expect(hasSteps(spec, bass, standard, all)).toBe(true);
    expect(hasSteps(spec, bass, standard, none)).toBe(false);
  }
});
