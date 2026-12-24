import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  createLadder,
  type Discipline,
  isStepDone,
  judgeRung,
  startingRung,
  stepStates,
} from "../src/index.ts";

test("a ladder finds the level from any start, in few rungs", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 9 }),
      fc.nat(9),
      fc.integer({ min: -1, max: 12 }),
      (rungs, top, start) => {
        const level = Math.min(top, rungs);
        const ladder = createLadder(rungs, start);
        const asked: number[] = [];
        for (let next = ladder.next(); next !== null; next = ladder.next()) {
          asked.push(next);
          ladder.answer(next < level);
        }
        expect(ladder.level()).toBe(level);
        expect(new Set(asked).size).toBe(asked.length);
        expect(asked.length).toBeLessThanOrEqual(Math.floor(rungs / 2) + 3);
      },
    ),
  );
});

test("who knew nothing before starts from the bottom", () => {
  expect(startingRung(5, [])).toBe(1);
  expect(startingRung(5, [0, 0])).toBe(0);
  expect(startingRung(5, [1, 1])).toBe(4);
  expect(startingRung(1, [])).toBe(0);
});

test("a rung ends as soon as it can be told", () => {
  const [yes, no] = [true, false];
  expect(judgeRung([yes, yes, yes], 1, "random")).toBe(null);
  expect(judgeRung([yes, no, yes, yes, yes], 1, "random")).toBe(true);
  expect(judgeRung([no, no], 1, "random")).toBe(false);
  expect(judgeRung([yes, yes, yes, yes], 2, "ear")).toBe(null);
  expect(judgeRung([yes, no, yes], 15, "pattern")).toBe(true);
});

const disciplines: Discipline[] = [
  { id: "neck", needs: [], steps: ["a", "b", "c", "d"].map((exercise) => ({ exercise })) },
  {
    id: "speed",
    needs: [{ discipline: "neck", steps: 2 }],
    steps: [
      { exercise: "run", bpm: 60 },
      { exercise: "run", bpm: 100 },
      { exercise: "run", bpm: 140 },
    ],
  },
];
const states = (...passed: string[]) => [...stepStates(disciplines, new Set(passed)).values()];

test("each discipline goes at its own pace", () => {
  expect(states()).toEqual([
    ["open", "open", "locked", "locked"],
    ["locked", "locked", "locked"],
  ]);
  // A hard one does not stop the rest.
  expect(states("b", "c")).toEqual([
    ["open", "done", "done", "open"],
    ["open", "open", "locked"],
  ]);
  // What is already known opens it, whatever the others.
  expect(states("run@100")[1]).toEqual(["done", "done", "open"]);
  const playable = (id: string) => id !== "a" && id !== "b";
  expect([...stepStates(disciplines, new Set(), playable).values()]).toEqual([
    ["locked", "locked", "open", "open"],
    ["open", "open", "locked"],
  ]);
});

test("a tempo covers the slower ones", () => {
  const passed = new Set(["run@95", "runner@200", "run"]);
  expect(isStepDone({ exercise: "run", bpm: 80 }, passed)).toBe(true);
  expect(isStepDone({ exercise: "run", bpm: 100 }, passed)).toBe(false);
});
