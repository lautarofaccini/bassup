import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  fretsFor,
  type Instrument,
  type ItemProgress,
  judge,
  type NeckQuestion,
  neckQuestions,
  nextQuestion,
  parseNote,
  pitchClassName,
  questionKey,
  recordAnswer,
  type Tuning,
} from "../src/index.ts";

const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const tuning = (...names: string[]): Tuning => ({
  a4Hz: 440,
  strings: names.map((name) => parseNote(name) ?? expect.fail(name)),
});
const standard = tuning("E1", "A1", "D2", "G2");
const cDrop = tuning("Bb0", "F1", "Bb1", "Eb2");
const C = 0;

describe("questions", () => {
  test("cover every natural note of every string up to fret 12", () => {
    expect(neckQuestions(bass, standard, { maxFret: 12, accidentals: false })).toHaveLength(28);
    expect(neckQuestions(bass, cDrop, { maxFret: 12, accidentals: true })).toHaveLength(48);
  });

  test("stay in the chosen zone", () => {
    const first = neckQuestions(bass, standard, { maxFret: 3, accidentals: false });
    const lowest = first
      .filter((q) => q.string === 0)
      .map((q) => pitchClassName(q.pitchClass, "american"));
    expect(lowest).toEqual(["E", "F", "G"]);
  });
});

describe("judge", () => {
  const cOnA: NeckQuestion = { string: 1, pitchClass: C };

  test("accepts the note anywhere on the string", () => {
    expect(fretsFor(bass, standard, cOnA)).toEqual([3, 15]);
    expect(judge(bass, standard, cOnA, 36)).toBe("right");
    expect(judge(bass, standard, cOnA, 48)).toBe("right");
  });

  test("tells a wrong octave from a wrong note", () => {
    expect(judge(bass, standard, cOnA, 60)).toBe("wrong_octave");
    expect(judge(bass, standard, cOnA, 24)).toBe("wrong_octave");
    expect(judge(bass, standard, cOnA, 38)).toBe("wrong_note");
  });

  test("every listed fret is right, in any tuning", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(standard, cDrop),
        fc.nat({ max: 3 }),
        fc.nat({ max: 11 }),
        (tuned, string, pitchClass) => {
          const question = { string, pitchClass };
          const open = tuned.strings[string]?.midi ?? Number.NaN;
          for (const fret of fretsFor(bass, tuned, question)) {
            expect(judge(bass, tuned, question, open + fret)).toBe("right");
          }
        },
      ),
    );
  });
});

describe("next question", () => {
  const questions = neckQuestions(bass, standard, { maxFret: 12, accidentals: false });

  test("never repeats the previous one and always picks from the list", () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 27 }),
        fc.double({ min: 0, max: 0.999999, noNaN: true }),
        (i, r) => {
          const previous = questions[i] ?? null;
          const next = nextQuestion(questions, new Map(), previous, () => r);
          expect(questions).toContain(next);
          expect(next).not.toEqual(previous);
        },
      ),
    );
  });

  test("asks more for what was failed", () => {
    const failed = questions[5] as NeckQuestion;
    const progress = new Map<string, ItemProgress>([
      [questionKey(failed), recordAnswer(undefined, false)],
    ]);
    const picks = Array.from({ length: 1000 }, (_, i) =>
      nextQuestion(questions, progress, null, () => i / 1000),
    );
    const times = (q?: NeckQuestion) => picks.filter((pick) => pick === q).length;
    expect(times(failed)).toBeGreaterThan(2 * times(questions[6]));
    expect(times(questions[6])).toBeGreaterThan(0);
  });

  test("a single question can repeat", () => {
    const only = questions.slice(0, 1);
    expect(nextQuestion(only, new Map(), only[0] ?? null)).toBe(only[0]);
  });

  test("the same note on another string is not asked next, unless it is all there is", () => {
    const all = neckQuestions(bass, standard, { maxFret: 12, accidentals: false });
    const previous = all.find(({ pitchClass }) => pitchClass === C) ?? expect.fail();
    for (let i = 0; i < 100; i++) {
      expect(nextQuestion(all, new Map(), previous, () => i / 100).pitchClass).not.toBe(C);
    }
    const sameNote = all.filter(({ pitchClass }) => pitchClass === C);
    expect(nextQuestion(sameNote, new Map(), previous)).not.toBe(previous);
  });
});

test("names in each notation", () => {
  expect(pitchClassName(0, "both")).toBe("C (Do)");
  expect(pitchClassName(1, "both")).toBe("C#/Db (Do#/Reb)");
  expect(pitchClassName(10, "latin")).toBe("La#/Sib");
  expect(pitchClassName(7, "american")).toBe("G");
});
