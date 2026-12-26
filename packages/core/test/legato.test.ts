import { expect, test } from "vitest";
import {
  exerciseSteps,
  judgeLegato,
  type LegatoNote,
  parseNote,
  type Technique,
  type TechniqueEvent,
} from "../src/index.ts";

const LATE = 0.08;
const pair = (from: number, to: number, how: Technique): LegatoNote[] =>
  Array.from({ length: 8 }, (_, i) => {
    const midi = i % 2 === 0 ? from : to;
    return { at: i / 2, midi, pitchClass: midi % 12, how: i % 2 === 0 ? null : how };
  });
const plucks = (asked: readonly LegatoNote[]) =>
  asked.map(({ at, midi }) => ({ attack: at + LATE, midi }));
const reach = (asked: readonly LegatoNote[], technique: Technique): TechniqueEvent[] =>
  asked.flatMap(({ at, midi, how }, i) =>
    how ? [{ technique, at: at + LATE, from: asked[i - 1]?.midi ?? 0, to: midi + 0.1 }] : [],
  );

test("a hammer-on is right with the first note plucked and the second one not", () => {
  const asked = pair(33, 35, "hammer");
  const heard = plucks(asked).filter((_, i) => i % 2 === 0);
  const run = judgeLegato(asked, heard, reach(asked, "hammer"), 0.5);
  expect(run).toMatchObject({ right: 8, plain: 0, extra: 0, clean: true, perfect: true });
});

test("the detector may hear the hammer-on as another note, an octave away", () => {
  const asked = pair(33, 35, "hammer");
  const heard = plucks(asked).map((note, i) => (i % 2 === 0 ? note : { ...note, midi: 47 }));
  expect(judgeLegato(asked, heard, reach(asked, "slide"), 0.5).perfect).toBe(true);
});

test("plucking every note is not a hammer-on", () => {
  const asked = pair(33, 35, "hammer");
  const run = judgeLegato(asked, plucks(asked), [], 0.5);
  expect(run).toMatchObject({ right: 4, plain: 4, clean: false });
  expect(run.notes[1]?.right).toBe(false);
});

test("one that failed does not spoil the run, and the wrong way does not count", () => {
  const asked = pair(35, 33, "pull");
  const events = reach(asked, "pull");
  expect(judgeLegato(asked, plucks(asked), events.slice(1), 0.5)).toMatchObject({
    plain: 1,
    clean: true,
    perfect: false,
  });
  const other = events.map((event) => ({ ...event, from: event.to, to: event.from }));
  expect(judgeLegato(asked, plucks(asked), other, 0.5).plain).toBe(4);
});

test("a bend has to reach the next fret, and its way there is not another note", () => {
  const asked = [0, 1, 2, 3].map(
    (i): LegatoNote => ({ at: 1.5 * i, midi: 50, pitchClass: 2, how: "bend" }),
  );
  const bends = (rise: number) =>
    asked.map(
      ({ at }): TechniqueEvent => ({
        technique: "bend",
        at: at + 0.4,
        from: 50,
        to: 50 + rise,
      }),
    );
  const heard = [...plucks(asked), { attack: 0.7, midi: 51 }];
  expect(judgeLegato(asked, heard, bends(0.9), 1.5).perfect).toBe(true);
  expect(judgeLegato(asked, heard, bends(0.4), 1.5)).toMatchObject({ plain: 4, clean: false });
});

test("asks for it on each string, and bends only the thinnest ones", () => {
  const bass = { kind: "bass", frets: 20, handedness: "right" } as const;
  const tuning = {
    strings: ["E1", "A1", "D2", "G2"].flatMap((name) => parseNote(name) ?? []),
    a4Hz: 440,
  };
  const options = { maxFret: 12, accidentals: false };
  const steps = (how: Technique) =>
    exerciseSteps(
      {
        kind: "legato",
        notes: [
          { fret: 5, finger: 1 },
          { fret: 7, finger: 3, how },
        ],
      },
      bass,
      tuning,
      options,
    );
  expect(new Set(steps("hammer").map(({ string }) => string)).size).toBe(4);
  expect(new Set(steps("bend").map(({ string }) => string))).toEqual(new Set([2, 3]));
  expect(steps("hammer")[1]).toMatchObject({ midi: 35, finger: 3, how: "hammer" });
});
