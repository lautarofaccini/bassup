import { expect, test } from "vitest";
import {
  type ChordShape,
  type ExerciseSpec,
  exerciseSteps,
  fitChord,
  hearStrums,
  type Instrument,
  itemKey,
  midiToHz,
  parseNote,
  type Tuning,
} from "../src/index.ts";

const RATE = 16_000;
const guitar: Instrument = { kind: "guitar", frets: 22, handedness: "right" };
const tuning = (names: string): Tuning => ({
  a4Hz: 440,
  strings: names.split(" ").map((name) => parseNote(name) ?? expect.fail(name)),
});
const standard = tuning("E2 A2 D3 G3 B3 E4");
const dropD = tuning("D2 A2 D3 G3 B3 E4");
const sevenStrings = tuning("B1 E2 A2 D3 G3 B3 E4");

const shape = (id: string, chord: ChordShape["chord"], frets: string): ChordShape => {
  const all = [...frets].map((each) => (each === "x" ? null : Number(each)));
  return { id, chord, frets: all, fingers: all.map((fret) => fret || null) };
};
const e = shape("e", "", "022100");
const em = shape("em", "m", "022000");
const am = shape("am", "m", "x02210");
const c = shape("c", "", "x32010");
const f5 = shape("f5", "5", "133xxx");
const options = { maxFret: 12, accidentals: false };

test("a shape sounds as the tuning says", () => {
  expect(fitChord(guitar, standard, e)).toMatchObject({ root: 4, chord: "" });
  expect(fitChord(guitar, tuning("Eb2 Ab2 Db3 Gb3 Bb3 Eb4"), e)?.root).toBe(3);
  expect(fitChord(guitar, sevenStrings, am)?.places[0]).toEqual({ string: 2, fret: 0 });
  // The lowest string is not where the shape expects it.
  expect(fitChord(guitar, dropD, e)).toBeNull();
  expect(fitChord(guitar, dropD, am)?.root).toBe(9);
  expect(fitChord({ ...guitar, kind: "bass" }, tuning("E1 A1 D2 G2"), am)).toBeNull();
});

test("a power chord takes one finger in a drop tuning", () => {
  const frets = (tuned: Tuning) => fitChord(guitar, tuned, f5)?.places.map(({ fret }) => fret);
  expect(frets(standard)).toEqual([1, 3, 3]);
  expect(frets(dropD)).toEqual([3, 3, 3]);
  expect(fitChord(guitar, dropD, f5)).toMatchObject({ root: 5, fingers: [1, 1, 1] });
});

test("a chord is learned string by string, and then asked whole from memory", () => {
  const spec: ExerciseSpec = { kind: "chords", shapes: [e, am] };
  const steps = exerciseSteps(spec, guitar, standard, options);
  const guided = steps.filter((step) => step.guided);
  expect(guided.map(({ midi }) => midi)).toEqual([40, 47, 52, 56, 59, 64, 45, 52, 57, 60, 64]);
  expect(guided.filter(({ first }) => first)).toHaveLength(2);
  const asked = steps.filter((step) => !step.guided);
  expect(asked.map((step) => itemKey(spec, standard, step))).toEqual([
    "chord:4:",
    "chord:9:m",
    "chord:4:",
    "chord:9:m",
  ]);
  expect(asked.every(({ prompt, shape }) => prompt === "strum" && shape)).toBe(true);
  // A broken string takes its chords away.
  const without = { ...options, skippedStrings: [0] };
  expect(exerciseSteps(spec, guitar, standard, without).every(({ root }) => root === 9)).toBe(true);
});

test("the changes fill one bar with each chord", () => {
  const spec: ExerciseSpec = { kind: "changes", progressions: [[em, am], [e]], figure: "x-x-" };
  const steps = exerciseSteps(spec, guitar, standard, options);
  const [first] = [steps.slice(0, 4)];
  expect(first?.map(({ slot, root }) => [slot, root])).toEqual([
    [0, 4],
    [2, 4],
    [4, 9],
    [6, 9],
  ]);
  // Both chords have to be possible.
  expect(exerciseSteps(spec, guitar, dropD, options)).toEqual([]);
});

/** Plain strings with some overtones, one after another as the pick crosses them. */
function strum(sound: Float32Array, at: number, midis: readonly number[]) {
  for (const [i, midi] of midis.entries()) {
    const start = Math.round((at + 0.008 * i) * RATE);
    for (let j = start; j < Math.min(sound.length, start + RATE); j++) {
      const time = (j - start) / RATE;
      for (const overtone of [1, 2, 3, 4, 5]) {
        const hz = midiToHz(midi) * overtone;
        const loud = (0.08 / overtone) * Math.exp(-time * (2 + 3 * overtone));
        sound[j] = (sound[j] ?? 0) + loud * Math.sin(2 * Math.PI * hz * time);
      }
    }
  }
}
const notes = (each: ChordShape) => {
  const { places } = fitChord(guitar, standard, each) ?? expect.fail(each.id);
  return places.map(({ string, fret }) => (standard.strings[string]?.midi ?? 0) + fret);
};

test("hears when each chord is strummed, and which one it is", () => {
  const sound = new Float32Array(5 * RATE);
  for (const [i, each] of [em, am, c, e].entries()) strum(sound, 0.5 + i, notes(each));
  strum(sound, 4.5, [57]);
  const chords = [em, am, c].map((each) => fitChord(guitar, standard, each) ?? expect.fail());
  const heard = hearStrums(sound, RATE, 440, chords, [0.5, 1.5, 2.5, 3.5, 4.5]);
  expect(heard.map(({ at }) => Math.round(10 * at) / 10)).toEqual([0.5, 1.5, 2.5, 3.5, 4.5]);
  // E is not E minor, and a string alone is no chord.
  expect(heard.map(({ chord }) => chord)).toEqual([0, 1, 2, null, null]);
});

test("a click over the strings that ring is not a strum", () => {
  const sound = new Float32Array(2 * RATE);
  strum(sound, 0.2, notes(em));
  for (let i = 0; i < 0.03 * RATE; i++) {
    sound[RATE + i] = (sound[RATE + i] ?? 0) + 0.2 * Math.sin((2 * Math.PI * 2093 * i) / RATE);
  }
  expect(hearStrums(sound, RATE, 440, [], [0.2, 1])).toHaveLength(1);
});

test("an arpeggio plays the strings of each chord one by one, and they keep ringing", () => {
  const spec: ExerciseSpec = {
    kind: "arpeggios",
    progressions: [[em, am], [e]],
    order: [0, -3, -2, -1],
  };
  const steps = exerciseSteps(spec, guitar, standard, options);
  expect(steps.slice(0, 8).map(({ midi }) => midi)).toEqual([40, 55, 59, 64, 45, 57, 60, 64]);
  expect(steps.slice(0, 8).filter(({ first }) => first)).toHaveLength(1);
  expect(steps.every(({ rings, shape }) => rings && !shape)).toBe(true);
  expect(steps[4]?.around).toHaveLength(5);
});
