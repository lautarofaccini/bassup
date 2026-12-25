import { expect, test } from "vitest";
import { learnHabits, type PluckOptions, pluck, type Stroke } from "../src/index.ts";

const COMFORTABLE: PluckOptions = { rakes: true };

/**
 * Notes with their length in eighths: "0" is an eighth on the lowest string, "0:2" a quarter,
 * "-" a rest and "~" a note that the left hand plays.
 */
function line(text: string, { bpm = 120, unit = 0.5, bar = 4 } = {}): Stroke[] {
  let beat = 0;
  let string = 0;
  return text.split(" ").flatMap((each) => {
    const [name = "", length = "1"] = each.split(":");
    const now = beat;
    beat += Number(length) * unit;
    if (name === "-") return [];
    if (name !== "~") string = Number(name);
    return [{ at: (now * 60) / bpm, beat: now, inBar: now % bar, string, plucked: name !== "~" }];
  });
}
const play = (text: string, how: Parameters<typeof line>[1] = {}, options = COMFORTABLE) =>
  pluck(line(text, how), null, options)
    .fingers.map((finger) => finger ?? "-")
    .join("");
/** Plays it over and over. */
const loop = (text: string, beats: number, how: Parameters<typeof line>[1] = {}) =>
  pluck(line(text, how), { beats, seconds: (beats * 60) / (how.bpm ?? 120) }, COMFORTABLE)
    .fingers.map((finger) => finger ?? "-")
    .join("");

test("even notes alternate, at any speed", () => {
  for (const bpm of [60, 100, 140, 200]) expect(play("0 0 0 0 0 0 0 0", { bpm })).toBe("12121212");
  expect(play("0:2 0:2 0:2 0:2")).toBe("1212");
  expect(play("0 0 0 0 0 0 0 0", { unit: 0.25 })).toBe("12121212");
});

test("after a quarter among eighths the finger does not change", () => {
  expect(play("0 0 0 0 0:2 0 0")).toBe("1212112");
  expect(play("0:2 0 0 0:2 0 0")).toBe("112112");
  expect(play("0 0 0:2 0 0 0:2", { bpm: 180 })).toBe("121121");
  // A dotted quarter is three places: it does change.
  expect(play("0 0 0 0 0:3 0 0 0 0 0")).toBe("1212121212");
});

test("a rest takes its place in the pulse", () => {
  expect(play("0 0 0 - 0 0 0 0")).toBe("1211212");
  expect(play("0 0 - 0 0 0 0 0")).toBe("1221212");
});

test("after a hammer-on or a pull-off it does not change, unless it lasts a quarter", () => {
  expect(play("0 0 0 ~ 0 0 0 0")).toBe("121-1212");
  expect(play("0 ~ 0 ~ 0 0 0 0")).toBe("1-1-1212");
  expect(play("0 0 0 ~:2 0 0 0")).toBe("121-212");
});

test("too fast to repeat, the fingers take turns", () => {
  // Gallops: at a walking pace the beat keeps its finger, and running it cannot.
  expect(play("0:2 0 0 0:2 0 0 0:2 0 0", { unit: 0.25, bpm: 80 })).toBe("112112112");
  expect(play("0:2 0 0 0:2 0 0 0:2 0 0", { unit: 0.25, bpm: 170 })).toBe("121212121");
});

test("down a string the finger falls when it is fast", () => {
  expect(play("3 2 1 0", { unit: 0.25 })).toBe("1111");
  expect(play("0 1 2 3", { unit: 0.25 })).toBe("1212");
});

test("a string change does not leave the order turned around", () => {
  const fingers = play("1 1 1 0 0 0 0 0 0 0 0 0 0 0 0 0", { bpm: 100 });
  expect(fingers.slice(8)).toBe("12121212");
});

test("a shuffle keeps a finger on the beat, and triplets take turns", () => {
  expect(play("0:2 0 0:2 0 0:2 0 0:2 0", { unit: 1 / 3 })).toBe("12121212");
  expect(play("0 0 0 0 0 0 0 0 0 0 0 0", { unit: 1 / 3 })).toBe("121212121212");
});

test("between two strings each finger stays on its own", () => {
  expect(play("0 1 0 1 0 1 0 1", { bpm: 160 })).toBe("12121212");
});

test("a riff that goes around starts alike", () => {
  for (const [text, beats] of [
    ["0 0 0:2 0 0 0 0", 4],
    ["0 0 0 0 0 1 0:2", 4],
    ["0:2 0 ~ 0 0 0 0", 4],
  ] as const) {
    const once = loop(text, beats);
    expect(once[0]).toBe("1");
    expect(loop(`${text} ${text}`, 2 * beats)).toBe(once + once);
  }
});

test("seven eighths come in turned around the next time, when they are fast", () => {
  const seven = "0 0 0 0 0 0 0";
  const fast = play(`${seven} ${seven}`, { bar: 3.5, bpm: 200 });
  expect(fast).toBe("12121212121212");
});

test("a chosen finger moves the ones around it", () => {
  const strokes = line("0 0 0 0", { bpm: 200 }).map((each, i) =>
    i === 0 ? { ...each, right: 2 as const } : each,
  );
  expect(pluck(strokes, null, COMFORTABLE).fingers).toEqual([2, 1, 2, 1]);
});

test("it learns from what the player corrects", () => {
  // Someone who always alternates.
  const text = "0 0 0 0 0:2 0 0 0:2 0 0";
  const strokes = line(text);
  const alternate = [1, 2, 1, 2, 1, 2, 1, 2, 1, 2];
  let habits = {};
  for (let i = 0; i < 8; i++) {
    const { fingers } = pluck(strokes, null, { rakes: true, habits });
    const wrong = fingers.findIndex((finger, at) => finger !== alternate[at]);
    if (wrong < 0) break;
    habits = learnHabits(
      habits,
      strokes,
      new Map(alternate.slice(0, wrong + 1).map((finger, at) => [at, finger as 1 | 2])),
      { rakes: true },
    );
  }
  expect(pluck(strokes, null, { rakes: true, habits }).fingers).toEqual(alternate);
  // And another tune comes out the same way.
  expect(play("0:2 0 0 0:2 0 0", {}, { rakes: true, habits })).toBe("121212");
});
