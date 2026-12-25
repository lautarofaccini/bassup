import { exporter, importer, Settings } from "@coderline/alphatab/core";
import { expect, test } from "vitest";
import { readScore } from "../src/index.ts";

const text = (value: string) => new TextEncoder().encode(value);

/** A Guitar Pro file, written by the same library that reads it. */
function guitarPro(tex: string): Uint8Array {
  const settings = new Settings();
  const reader = new importer.AlphaTexImporter();
  reader.initFromString(tex, settings);
  return new exporter.Gp7Exporter().export(reader.readScore(), settings);
}

test("reads the parts of a Guitar Pro file, with repeats, ties and techniques", () => {
  const file = guitarPro(`\\title "Riff" \\artist "Band" \\tempo 90
\\track "Guitar" \\staff{tabs} \\tuning (E4 B3 G3 D3 A2 E2) 3.6.1 | 3.6.1
\\track "Bass" \\instrument 33 \\staff{tabs} \\tuning (G2 D2 A1 E1)
\\ro 3.4.4 5.4.8 -.4.8 x.3.4 r.4 | \\rc 2 \\tempo 120 \\ts 3 4 0.3{h}.4 2.3.4 (3.4 5.2).4`);
  const score = readScore(file, "file.gp") ?? expect.fail("Not read");
  expect(score.title).toBe("Band – Riff");
  expect(score.parts.map(({ name, instrument }) => [name, instrument])).toEqual([
    ["Guitar", "guitar"],
    ["Bass", "bass"],
  ]);
  const song = score.parts[1]?.song;
  expect(song?.strings).toEqual([28, 33, 38, 43]);
  expect(song?.bars).toEqual([
    { at: 0, beats: 4, bpm: 90 },
    { at: 4, beats: 3, bpm: 120 },
    { at: 7, beats: 4, bpm: 90 },
    { at: 11, beats: 3, bpm: 120 },
  ]);
  expect(song?.notes.slice(0, 7)).toEqual([
    { at: 0, length: 1, midi: 31, place: { string: 0, fret: 3 } },
    { at: 1, length: 1, midi: 33, place: { string: 0, fret: 5 } },
    { at: 2, length: 1, midi: null, place: { string: 1, fret: 0 } },
    { at: 4, length: 1, midi: 33, place: { string: 1, fret: 0 } },
    { at: 5, length: 1, midi: 35, place: { string: 1, fret: 2 }, how: "hammer" },
    { at: 6, length: 1, midi: 31, place: { string: 0, fret: 3 } },
    { at: 6, length: 1, midi: 43, place: { string: 2, fret: 5 } },
  ]);
  expect(song?.notes).toHaveLength(14);
});

test("reads MusicXML without strings", () => {
  const note = (step: string, octave: number, duration: number) =>
    `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>${duration}</duration><voice>1</voice><type>${duration === 2 ? "half" : "quarter"}</type></note>`;
  const file = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><part-list><score-part id="P1"><part-name>Bass</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>
${note("E", 2, 2)}${note("G", 2, 1)}${note("A", 2, 1)}</measure></part></score-partwise>`;
  const song = readScore(text(file), "walk.musicxml")?.parts[0]?.song;
  expect(song?.strings).toEqual([]);
  expect(song?.notes.map(({ at, length, midi, place }) => [at, length, midi, place])).toEqual([
    [0, 2, 40, null],
    [2, 1, 43, null],
    [3, 1, 45, null],
  ]);
});

test("reads a text, and tells when there is nothing to play", () => {
  const tab = "G|----|\nD|----|\nA|--2-|\nE|0---|\n";
  expect(readScore(text(tab), "riff.txt")).toMatchObject({
    title: "riff",
    parts: [{ name: "riff" }],
  });
  expect(readScore(text("Hello"), "notes.txt")).toBeNull();
  expect(() => readScore(text("<html></html>"), "page.xml")).toThrow();
});
