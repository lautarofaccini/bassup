import { expect, test } from "vitest";
import {
  addHits,
  BASS_INPUTS,
  bassInputs,
  chooseNotes,
  createSurroundings,
  FOLLOWED_INPUTS,
  findRises,
  followNotes,
  hearRiff,
  type MaybeNote,
  midiToHz,
  TAKE_RATE,
  toTakeRate,
  withoutNoise,
} from "../src/index.ts";

/** A string that is plucked at each moment, and rings. */
function pluck(notes: readonly { at: number; midi: number }[], seconds: number, rate: number) {
  const samples = new Float32Array(seconds * rate);
  for (const { at, midi } of notes) {
    const from = Math.round(at * rate);
    for (let i = from; i < samples.length; i++) {
      const t = (i - from) / rate;
      for (let k = 1; k <= 6; k++) {
        const wave = Math.sin(2 * Math.PI * k * midiToHz(midi, 440) * t);
        samples[i] = (samples[i] ?? 0) + (0.2 / k) * Math.exp(-2 * t) * wave;
      }
    }
  }
  return samples;
}

test("brings a sound to another rate without changing its pitch or its length", () => {
  const sine = (rate: number) =>
    Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 220 * i) / rate));
  const brought = toTakeRate(sine(48_000), 48_000);
  expect(brought).toHaveLength(TAKE_RATE);
  const wanted = sine(TAKE_RATE);
  for (let i = 2000; i < 2100; i++) expect(brought[i]).toBeCloseTo(wanted[i] ?? 0, 2);
});

test("finds when a string is plucked, also while another one rings", () => {
  const rises = findRises(
    pluck(
      [
        { at: 0.5, midi: 28 },
        { at: 0.9, midi: 40 },
        { at: 1.3, midi: 45 },
      ],
      2,
      TAKE_RATE,
    ),
  );
  for (const at of [0.5, 0.9, 1.3]) {
    expect(rises.some((rise) => Math.abs(rise - at) < 0.03)).toBe(true);
  }
});

test("the network is told how loud each thing is next to the loudest, whatever the volume", () => {
  const sound = pluck([{ at: 0.5, midi: 33 }], 1, TAKE_RATE);
  const around = createSurroundings(440);
  const inputs = bassInputs(around(sound, 0.5))(33);
  expect(inputs).toHaveLength(BASS_INPUTS);
  const quiet = bassInputs(
    around(
      sound.map((x) => x / 10),
      0.5,
    ),
  )(33);
  inputs.forEach((x, i) => {
    expect(quiet[i]).toBeCloseTo(x, 3);
  });
});

const sure = (at: number, ...all: [number, number][]): MaybeNote => ({ at, sure: new Map(all) });

test("a faint noise is not a note, unless the live detector heard it", () => {
  const maybe = [sure(1, [40, 0.5]), sure(2, [40, 0.5]), sure(3, [40, 0.5])];
  const plucks = [{ at: 1.01, midi: 40.1, level: 0.1 }];
  const levels = new Map([
    [1, 0.01],
    [2, 0.01],
    [3, 0.08],
  ]);
  const loud = withoutNoise(maybe, plucks, (at) => levels.get(at) ?? 0);
  expect(loud.map(({ at }) => at)).toEqual([1, 3]);
});

test("a new note grows, and one that was ringing does not", async () => {
  const sound = pluck(
    [
      { at: 0.5, midi: 33 },
      { at: 1.2, midi: 40 },
    ],
    2,
    TAKE_RATE,
  );
  const maybe = [sure(1.2, [33, 0.6], [40, 0.6])];
  const followed = await followNotes(sound, maybe, [{ at: 1.21, midi: 40 }], 440);
  const growthOf = (midi: number) => followed.find((each) => each.midi === midi)?.inputs[5] ?? 0;
  expect(followed.every(({ inputs }) => inputs.length === FOLLOWED_INPUTS)).toBe(true);
  // Tens of decibels.
  expect(growthOf(40)).toBeGreaterThan(1.5);
  // They share an overtone, which grows.
  expect(growthOf(33)).toBeLessThan(growthOf(40) / 2);
});

test("the camera helps to choose between two notes, and never makes one up", () => {
  const isPressed = (_: number, midi: number) => midi === 41;
  expect(chooseNotes([sure(1, [40, 0.5], [41, 0.4])], isPressed)).toEqual([{ at: 1, midi: 41 }]);
  expect(chooseNotes([sure(1, [41, 0.1])], isPressed)).toEqual([]);
  // Two of the same pluck are one.
  expect(chooseNotes([sure(1, [40, 0.5]), sure(1.05, [40, 0.9])])).toEqual([
    { at: 1.05, midi: 40 },
  ]);
});

test("a muted hit is added where there is no note", () => {
  const hit = (at: number) => ({ at, midi: null, level: 0.1 });
  const note = { at: 1, midi: 40, level: 0.1 };
  expect(addHits([note], [hit(1.02), hit(0.5)])).toEqual([hit(0.5), note]);
});

test("a riff that comes back completes the turn where a note was not clear", () => {
  const slot = 0.125;
  const riff = [28, 28, 40, 28, 38, 28, 37, 31];
  const maybe = Array.from({ length: 5 }, (_, turn) =>
    riff.map((midi, i) => {
      const at = (turn * 16 + 2 * i) * slot;
      // In the third turn one is almost lost, and another one sounds like something else.
      if (turn === 2 && i === 2) return sure(at, [midi, 0.15]);
      if (turn === 2 && i === 4) return sure(at, [midi, 0.3], [50, 0.45]);
      return sure(at, [midi, 0.95]);
    }),
  ).flat();
  const first = chooseNotes(maybe);
  expect(first).toHaveLength(39);
  const heard = hearRiff(maybe, first, slot, 0);
  expect(heard.map(({ midi }) => midi)).toEqual(Array.from({ length: 5 }, () => riff).flat());
});

test("what does not repeat stays as it was heard", () => {
  const maybe = [28, 31, 33, 40, 35, 38, 43, 36, 29, 45, 30, 41].map((midi, i) =>
    sure(i * 0.25, [midi, 0.9]),
  );
  const notes = chooseNotes(maybe);
  expect(hearRiff(maybe, notes, 0.125, 0)).toEqual(notes);
});
