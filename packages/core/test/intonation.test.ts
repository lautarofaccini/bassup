import { expect, test } from "vitest";
import { createIntonation } from "../src/index.ts";

test("an instrument that is half a semitone low reads its own notes", () => {
  const bass = createIntonation();
  // What a phone heard of a bass whose low string was 45 cents flat.
  for (const [pitch, midi] of [
    [27.51, 28],
    [28.77, 29],
    [29.61, 30],
    [30.57, 31],
  ] as const) {
    bass.hear(pitch);
    expect(bass.read(pitch)).toBe(midi);
    bass.know(pitch, midi);
  }
  const later = [
    [33.43, 34],
    [37.49, 38],
    [27.47, 28],
    [30.31, 31],
    [30.45, 31],
    [30.46, 31],
    [30.45, 31],
    [32.19, 33],
  ] as const;
  for (const [pitch, midi] of later) {
    bass.hear(pitch);
    expect(bass.read(pitch), `${pitch}`).toBe(midi);
  }
});

test("a note between two is the one that was asked, from the first one", () => {
  const bass = createIntonation();
  bass.hear(27.47);
  expect(bass.read(27.47)).toBe(27);
  expect(bass.read(27.47, (midi) => midi === 28)).toBe(28);
  // Another fret is another note.
  expect(bass.read(27.05, (midi) => midi === 28)).toBe(27);
  expect(bass.read(29.1, (midi) => midi === 28)).toBe(29);
});

test("a string that is in tune, or notes that do not agree, change nothing", () => {
  const bass = createIntonation();
  for (const pitch of [28.05, 33.1, 38.02, 43.08]) bass.hear(pitch);
  expect(Math.abs(bass.offset())).toBeLessThan(0.1);
  bass.reset();
  for (const pitch of [28.4, 33.0, 37.6, 43.0, 45.5]) bass.hear(pitch);
  expect(bass.offset()).toBe(0);
});

test("it follows the player who tunes in the middle", () => {
  const bass = createIntonation();
  for (let i = 0; i < 8; i++) bass.hear(27.6);
  expect(bass.offset()).toBeCloseTo(-0.4);
  for (let i = 0; i < 8; i++) bass.hear(28);
  expect(bass.offset()).toBeCloseTo(0);
});
