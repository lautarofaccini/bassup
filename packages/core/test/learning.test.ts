import { describe, expect, it } from "vitest";
import { createLearning, type NeckQuestion, questionKey } from "../src/index.ts";

const notes = (count: number): NeckQuestion[] =>
  Array.from({ length: count }, (_, pitchClass) => ({ string: 0, pitchClass }));

/** Answers everything right, and tells what was asked. */
function play(learning: ReturnType<typeof createLearning>, times: number) {
  return Array.from({ length: times }, () => {
    const { question, guided } = learning.next();
    if (!guided) learning.answer(question, true);
    return { name: question.pitchClass, guided };
  });
}

describe("learning notes little by little", () => {
  it("shows each note before asking for it, two at a time", () => {
    const learning = createLearning(notes(7), () => false, new Map());
    const asked = play(learning, 60);
    expect(asked.slice(0, 4)).toEqual([
      { name: 0, guided: true },
      { name: 1, guided: true },
      { name: 0, guided: false },
      { name: 1, guided: false },
    ]);
    const shown = new Set<number>();
    const rights = new Map<number, number>();
    for (const { name, guided } of asked) {
      if (guided) {
        const unknown = [...shown].filter((each) => (rights.get(each) ?? 0) < 2);
        expect(unknown.length).toBeLessThan(2);
        shown.add(name);
      } else {
        expect(shown).toContain(name);
        rights.set(name, (rights.get(name) ?? 0) + 1);
      }
    }
    expect(shown.size).toBe(7);
    expect(learning.isDone()).toBe(true);
  });

  it("does not show again what is known, and mixes it with the new", () => {
    const learning = createLearning(notes(6), ({ pitchClass }) => pitchClass < 4, new Map());
    const asked = play(learning, 30);
    expect(asked.filter(({ guided }) => guided).map(({ name }) => name)).toEqual([4, 5]);
    expect(new Set(asked.map(({ name }) => name)).size).toBe(6);
    expect(createLearning(notes(3), () => true, new Map()).isDone()).toBe(true);
  });

  it("waits with the new notes after a mistake", () => {
    const learning = createLearning(notes(6), ({ pitchClass }) => pitchClass < 3, new Map());
    const first = learning.next();
    expect(first.guided).toBe(true);
    learning.answer({ string: 0, pitchClass: 0 }, false);
    for (let i = 0; i < 6; i++) {
      const { question, guided } = learning.next();
      expect(guided).toBe(false);
      learning.answer(question, false);
    }
    expect(learning.isNew(first.question)).toBe(true);
    expect(learning.isDone()).toBe(false);
  });

  it("works with a single note", () => {
    const asked = play(
      createLearning(notes(1), () => false, new Map()),
      4,
    );
    expect(asked.map(({ guided }) => guided)).toEqual([true, false, false, false]);
    expect(questionKey({ string: 0, pitchClass: 0 })).toBe("0:0");
  });
});
