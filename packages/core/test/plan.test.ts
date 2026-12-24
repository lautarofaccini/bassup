import * as fc from "fast-check";
import { expect, test } from "vitest";
import {
  type Block,
  blockLength,
  type Candidate,
  chooseNext,
  dailyGoals,
  isPassed,
  isStuck,
  needsHelp,
  streak,
  unitStates,
} from "../src/index.ts";

const DAY = 86_400_000;
const NOW = 100 * DAY;
const times = (count: number, value: boolean) => Array<boolean>(count).fill(value);

const candidate = (id: string, module: string, more: Partial<Candidate> = {}): Candidate => ({
  id,
  module,
  passed: false,
  current: true,
  past: undefined,
  ...more,
});
const known = (id: string, module: string, daysAgo: number, right = 20) =>
  candidate(id, module, {
    passed: true,
    current: false,
    past: { exerciseId: id, asked: 20, right, days: 2, lastAt: NOW - daysAgo * DAY },
  });
const block = ({ id, module, passed }: Candidate, hard = false): Block => ({
  id,
  module,
  passed,
  hard,
});

test("passes with eight of the latest ten, or three clean series of five", () => {
  expect(isPassed([...times(8, true), ...times(2, false)], false)).toBe(true);
  expect(isPassed([...times(3, false), ...times(20, true)], false)).toBe(false);
  expect(isPassed(times(7, true), false)).toBe(false);
  expect(isPassed([true, false, true, false, true], true)).toBe(true);
  expect(isPassed([false, false, false, true, true, true], true)).toBe(false);
});

test("a unit opens the next one with one exercise left", () => {
  const units = ["a", "b", "c"].map((id) => ({ id, exercises: [`${id}1`, `${id}2`, `${id}3`] }));
  const states = (...passed: string[]) => unitStates(units, new Set(passed));
  expect(states()).toEqual(["open", "locked", "locked"]);
  expect(states("a1")).toEqual(["open", "locked", "locked"]);
  expect(states("a1", "a3")).toEqual(["done", "open", "locked"]);
  expect(states("b1", "b2")).toEqual(["open", "done", "open"]);
  expect(states("c1", "c2")).toEqual(["open", "open", "done"]);
  // What cannot be played with the chosen strings does not block.
  const playable = (id: string) => !id.startsWith("b") && id !== "a3";
  expect(unitStates(units, new Set(["a1"]), playable)).toEqual(["done", "open", "open"]);
});

test("a unit can be passed without a metronome", () => {
  const units = [
    { id: "a", exercises: ["a1", "a2", "beat1", "beat2"] },
    { id: "b", exercises: ["b1"] },
  ];
  const states = (...passed: string[]) =>
    unitStates(units, new Set(passed), undefined, (id) => id.startsWith("beat"));
  expect(states("a1", "beat1")).toEqual(["open", "locked"]);
  expect(states("a1", "a2")).toEqual(["done", "open"]);
});

test("a day mixes skills, and reviews what was learned a while ago", () => {
  const start = [
    candidate("strings", "neck"),
    candidate("pulse", "tempo"),
    candidate("low", "neck"),
  ];
  expect(dailyGoals(start, NOW).map(({ id }) => id)).toEqual(["strings", "pulse", "low"]);
  const later = [
    candidate("scale", "scales"),
    candidate("ear", "ear"),
    candidate("sharps", "neck"),
    known("fresh", "neck", 1),
    known("old", "neck", 9),
  ];
  expect(dailyGoals(later, NOW).map(({ id }) => id)).toContain("old");
  expect(dailyGoals(later, NOW).map(({ id }) => id)).not.toContain("fresh");
  expect(dailyGoals([], NOW)).toEqual([]);
});

test("something known comes after something that went badly", () => {
  const hard = candidate("scale", "scales");
  const all = [hard, candidate("ear", "ear"), known("strings", "neck", 3)];
  expect(chooseNext(all, [block(hard, true)], NOW)?.id).toBe("strings");
});

test("a long session never repeats an exercise in a row and uses them all", () => {
  const modules = ["neck", "scales", "ear", "tempo"];
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.boolean(), fc.integer({ min: 0, max: 30 }), fc.integer({ max: 3 })), {
        minLength: 2,
        maxLength: 8,
      }),
      (list) => {
        const all = list.map(([passed, days], i) => {
          const module = modules[i % modules.length] ?? "";
          return passed ? known(`e${i}`, module, days) : candidate(`e${i}`, module);
        });
        const done: Block[] = [];
        for (let i = 0; i < 60; i++) {
          const next = chooseNext(all, done, NOW);
          if (!next) throw new Error("Nothing to practise");
          expect(next.id).not.toBe(done.at(-1)?.id);
          done.push(block(next));
        }
        expect(new Set(done.map(({ id }) => id)).size).toBe(all.length);
      },
    ),
  );
});

test("a minute is one exercise and longer sessions have several", () => {
  const blocks = (minutes: number) => {
    const all: number[] = [];
    let played = 0;
    while (blockLength(minutes, played) > 0) {
      all.push(blockLength(minutes, played) / 1000);
      played += blockLength(minutes, played);
    }
    return all;
  };
  expect(blocks(1)).toEqual([60]);
  expect(blocks(5)).toEqual([100, 100, 100]);
  expect(blocks(15)).toEqual([180, 180, 180, 180, 180]);
  expect(blockLength(null, 1e9)).toBe(180_000);
});

test("the streak waits for today", () => {
  expect(streak([], 10)).toBe(0);
  expect(streak([10, 9, 8, 5], 10)).toBe(3);
  expect(streak([9, 8, 5], 10)).toBe(2);
  expect(streak([8, 7], 10)).toBe(0);
});

test("help goes away with right answers and comes back with mistakes", () => {
  expect(needsHelp(false, [])).toBe(true);
  expect(needsHelp(false, times(10, true))).toBe(false);
  expect(needsHelp(true, [])).toBe(false);
  expect(needsHelp(true, [true, false, false, false, true])).toBe(true);
  expect(isStuck(times(7, false))).toBe(false);
  expect(isStuck([...times(6, false), true, true])).toBe(true);
  expect(isStuck([...times(8, false), ...times(3, true)])).toBe(false);
});

test("what is solid waits longer than what is shaky, but comes back", () => {
  const solid = (daysAgo: number) => known("solid", "a", daysAgo);
  const shaky = (daysAgo: number) => known("shaky", "b", daysAgo, 15);
  expect(chooseNext([solid(3), shaky(1)], [], NOW)?.id).toBe("shaky");
  expect(chooseNext([solid(8), shaky(1)], [], NOW)?.id).toBe("solid");
});
