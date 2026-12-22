import { expect, test } from "vitest";
import {
  type Instrument,
  neckRoute,
  parseNote,
  pitchClassName,
  type RouteStep,
  type Tuning,
} from "../src/index.ts";

const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const tuning = (...names: string[]): Tuning => ({
  a4Hz: 440,
  strings: names.map((name) => parseNote(name) ?? expect.fail(name)),
});
const standard = tuning("E1", "A1", "D2", "G2");
const cDrop = tuning("Bb0", "F1", "Bb1", "Eb2");
const write = ({ string, pitchClass, guided }: RouteStep) =>
  `${string}${pitchClassName(pitchClass, "american")}${guided ? "*" : ""}`;

test("goes up and down with help, then from memory, then mixes two notes", () => {
  const route = neckRoute(bass, standard, { maxFret: 12, accidentals: false }).map(write);
  expect(route.slice(0, 13).join(" ")).toBe("0C* 1C* 2C* 3C* 2C* 1C* 0C* 1C 2C 3C 2C 1C 0C");
  expect(route.slice(26, 34).join(" ")).toBe("0C 1F 1C 2F 2C 3F 3C 0B*");
});

test("a single string goes through its notes in order", () => {
  const only = { maxFret: 5, accidentals: false, skippedStrings: [1, 2, 3] };
  const route = neckRoute(bass, standard, only).map(write).join(" ");
  expect(route).toBe("0E* 0F* 0G* 0A* 0G* 0F* 0E* 0F 0G 0A 0G 0F");
  const one = neckRoute(bass, standard, { ...only, skippedNotes: [4, 7, 9] }).map(write);
  expect(one).toEqual(["0F*", "0F"]);
});

test("leaves out strings and notes, and may end up empty", () => {
  const options = { maxFret: 12, accidentals: false, skippedStrings: [0, 3], skippedNotes: [5] };
  const route = neckRoute(bass, standard, options);
  expect(new Set(route.map((step) => step.string))).toEqual(new Set([1, 2]));
  expect(route.some((step) => step.pitchClass === 5)).toBe(false);
  expect(neckRoute(bass, standard, { ...options, skippedStrings: [0, 1, 2, 3] })).toEqual([]);
});

test("never asks for the same position twice in a row and covers every note", () => {
  for (const tuned of [standard, cDrop]) {
    for (const maxFret of [5, 7, 12]) {
      for (const accidentals of [true, false]) {
        const route = neckRoute(bass, tuned, { maxFret, accidentals });
        const key = (step: RouteStep) => `${step.string}:${step.pitchClass}`;
        route.forEach((step, i) => {
          const next = route[(i + 1) % route.length] as RouteStep;
          expect(key(next)).not.toBe(key(step));
        });
        expect(new Set(route.map((step) => step.pitchClass)).size).toBe(accidentals ? 12 : 7);
      }
    }
  }
});
