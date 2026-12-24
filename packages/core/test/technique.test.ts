import { describe, expect, it } from "vitest";
import { type CurveMoment, findTechniques } from "../src/index.ts";

const STEP = 256 / 48_000;
const OPTIONS = { gate: 0.05, suppressed: false };

/** A string that is plucked at the start and fades. Null leaves it without a pitch. */
const sound = (
  seconds: number,
  midi: (at: number) => number | null,
  level: (at: number) => number = (at) => 0.5 * Math.exp(-at),
): CurveMoment[] =>
  Array.from({ length: Math.round(seconds / STEP) }, (_, i) => ({
    at: i * STEP,
    midi: midi(i * STEP),
    level: level(i * STEP),
  }));
const found = (curve: CurveMoment[]) =>
  findTechniques(curve, OPTIONS).map(({ technique }) => technique);

describe("techniques", () => {
  it("tells a hammer-on and a pull-off, and when", () => {
    const up = sound(1.5, (at) => (at < 0.6 ? 48 : at < 0.63 ? null : 50));
    const [event] = findTechniques(up, OPTIONS);
    expect(event).toMatchObject({ technique: "hammer", from: 48, to: 50 });
    expect(event?.at).toBeCloseTo(0.6, 1);
    expect(found(sound(1.5, (at) => (at < 0.6 ? 50 : 48)))).toEqual(["pull"]);
  });

  it("does not take a pluck for one: the finger stops the string first", () => {
    const pluck = sound(
      1.5,
      (at) => (at < 0.6 ? 48 : at < 0.63 ? null : 50),
      (at) => (at < 0.58 ? 0.4 : at < 0.62 ? 0.03 : 0.5),
    );
    expect(found(pluck)).toEqual([]);
  });

  it("tells a slide by the frets in between", () => {
    const slide = (at: number) => (at < 0.6 ? 48 : at < 0.68 ? 49 : 50);
    expect(found(sound(1.5, slide))).toEqual(["slide"]);
  });

  it("tells a bend, and not a note that stays or falls", () => {
    const bend = (at: number) => 50 + (at < 0.4 ? 0 : Math.min(0.8, 4 * (at - 0.4)));
    expect(found(sound(1.5, bend))).toEqual(["bend"]);
    expect(found(sound(1.5, () => 50))).toEqual([]);
    expect(found(sound(1.5, (at) => 50 - 0.3 * at))).toEqual([]);
  });

  it("tells a vibrato", () => {
    const wave = (at: number) => 50 + 0.2 * Math.sin(2 * Math.PI * 5 * at);
    expect(found(sound(1.5, wave))).toEqual(["vibrato"]);
  });

  it("ignores what is quieter than the gate", () => {
    const quiet = sound(
      1.5,
      (at) => (at < 0.6 ? 48 : 50),
      () => 0.01,
    );
    expect(found(quiet)).toEqual([]);
  });
});
