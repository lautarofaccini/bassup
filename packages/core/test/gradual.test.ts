import { expect, test } from "vitest";
import {
  type ExerciseSpec,
  exerciseSteps,
  type Instrument,
  isFirstTime,
  lessonAgain,
  littleByLittle,
  type NeckOptions,
  parseNote,
  type Step,
} from "../src/index.ts";

const bass: Instrument = { kind: "bass", frets: 20, handedness: "right" };
const strings = ["E1", "A1", "D2", "G2"].map((name) => parseNote(name) ?? expect.fail(name));
const all: NeckOptions = { maxFret: 12, accidentals: false };
const whole = (spec: ExerciseSpec, options = all) =>
  exerciseSteps(spec, bass, { a4Hz: 440, strings }, options);
const steps = (spec: ExerciseSpec, options = all) => littleByLittle(whole(spec, options));

const SCALE: ExerciseSpec = {
  kind: "pattern",
  patterns: [{ id: "major", semitones: [2, 4, 5, 7, 9, 11, 12] }],
  back: true,
  fromRoot: false,
};
const THEORY: ExerciseSpec = {
  kind: "theory",
  patterns: [
    { id: "fourth", semitones: [5] },
    { id: "fifth", semitones: [7] },
  ],
};
const LEARNED: ExerciseSpec[] = [
  SCALE,
  THEORY,
  { kind: "unison" },
  { kind: "frets", frets: [3, 5, 7, 9, 12] },
  { kind: "chromatic" },
  { kind: "cycle", semitones: 5 },
];

const place = (step: Step) =>
  `${step.pattern} ${step.root} ${step.at[0]?.string}/${step.at[0]?.fret}`;
/** Each series as "shown 4", "tried 4" right after it, "part 7" or "asked 13". */
const shapes = (list: readonly Step[], end = list.length) => {
  const out: string[] = [];
  let count = 0;
  for (const { guided, rehearsal, partial, last } of list.slice(0, end)) {
    count++;
    if (!last) continue;
    out.push(`${guided ? "shown" : rehearsal ? "tried" : partial ? "part" : "asked"} ${count}`);
    count = 0;
  }
  return out;
};

test("nothing is asked before it was shown and played", () => {
  for (const spec of LEARNED) {
    const seen = new Set<string>();
    // The other roots of a scale repeat its shape, and they are shown too.
    for (const step of steps(spec)) {
      if (step.guided) seen.add(place(step));
      else expect(seen).toContain(place(step));
    }
  }
});

test("at most four new notes are shown before asking for them", () => {
  for (const spec of LEARNED) {
    const list = steps(spec);
    const seen = new Set<string | null>();
    let shown = 0;
    for (const step of list) {
      if (!step.guided) shown = 0;
      else if (step.prompt === "theory" || !seen.has(step.pattern)) shown++;
      expect(shown).toBeLessThanOrEqual(4);
      if (step.last && !step.guided) seen.add(step.pattern);
      seen.delete(null);
    }
  }
});

test("a scale grows from its first notes until it goes up and back", () => {
  expect(shapes(steps(SCALE)).slice(0, 8)).toEqual([
    "shown 4",
    "tried 4",
    "shown 4",
    "tried 4",
    "part 8",
    "asked 15",
    // From another root it is the same shape.
    "shown 15",
    "asked 15",
  ]);
});

test("a question is asked right after it is shown, and again after the next one", () => {
  const list = steps(THEORY);
  const [first, second] = [list[0], list[2]].map((step) => place(step as Step));
  expect(list.slice(0, 5).map(place)).toEqual([first, first, second, second, first]);
  expect(shapes(list, 5)).toEqual(["shown 1", "tried 1", "shown 1", "tried 1", "part 1"]);
});

test("the same pitch on two strings goes together", () => {
  const list = steps({ kind: "unison" }).slice(0, 4);
  expect(list.map(({ at }) => `${at[0]?.string}/${at[0]?.fret}`).join(" ")).toBe("0/5 1/0 0/5 1/0");
});

test("what has no lesson stays as it is", () => {
  for (const spec of [
    // It already goes twice over a few places before asking for them.
    { kind: "note" },
    { kind: "ear", patterns: [{ id: "third", semitones: [4] }] },
  ] satisfies ExerciseSpec[]) {
    expect(steps(spec)).toEqual(whole(spec));
  }
});

test("the first time is told apart from a shape that is known", () => {
  const list = steps(SCALE);
  const second = list.findIndex(({ root, guided }) => guided && root !== list[0]?.root);
  expect(isFirstTime(list, 0)).toBe(true);
  expect(isFirstTime(list, second)).toBe(false);
  // The second half of the scale is still new.
  expect(isFirstTime(list, 8)).toBe(true);
  const theory = steps(THEORY);
  expect(theory.every((step, i) => !step.guided || isFirstTime(theory, i))).toBe(true);
});

test("after a mistake only that part is shown and asked again", () => {
  const list = steps(SCALE);
  // The sixth note of the whole scale is in the second part.
  const missed = shapes(list)
    .slice(0, 5)
    .reduce((sum, each) => sum + Number(each.slice(6)), 5);
  const again = lessonAgain(list, missed) ?? expect.fail("never shown");
  expect(shapes(again)).toEqual(["shown 4", "tried 4"]);
  expect(again.map(place)).toContain(place(list[missed] as Step));
  expect(lessonAgain(list, 0)).toBe(null);
});

test("a missed question is shown and asked again, with the one of the same pitch", () => {
  const places = (list: Step[] | null) =>
    list?.map(({ at, guided }) => `${guided ? "shown" : "tried"} ${at[0]?.string}/${at[0]?.fret}`);
  const pairs = steps({ kind: "unison" });
  for (const missed of [2, 3, pairs.findIndex(({ partial }) => partial)]) {
    const [low, high] = pairs;
    expect(places(lessonAgain(pairs, missed))).toEqual([
      "shown 0/5",
      "shown 1/0",
      "tried 0/5",
      "tried 1/0",
    ]);
    expect([low?.at[0]?.fret, high?.at[0]?.fret]).toEqual([5, 0]);
  }
  const loose = steps({ kind: "note" });
  const missed = loose.findIndex(({ guided }) => !guided);
  const [shown, tried, ...rest] = places(lessonAgain(loose, missed)) ?? [];
  expect(rest).toEqual([]);
  expect(shown?.slice(6)).toBe(tried?.slice(6));
});

test("a part that starts in the middle of a series says its first note", () => {
  const list = steps({ kind: "cycle", semitones: 5 });
  expect(list.some(({ first, prompt }) => first && prompt === "next")).toBe(false);
  expect(list.some(({ prompt }) => prompt === "next")).toBe(true);
});
