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
