import type { InstrumentKind } from "./instrument.ts";
import { pitchClassOf } from "./notation.ts";
import { parseNote } from "./note.ts";
import type { Song, SongBar, SongNote } from "./song.ts";
import type { TabTechnique } from "./tab.ts";

/** The usual open strings, the lowest first. */
const USUAL: Record<InstrumentKind, Record<number, readonly number[]>> = {
  bass: {
    4: [28, 33, 38, 43],
    5: [23, 28, 33, 38, 43],
    6: [23, 28, 33, 38, 43, 48],
  },
  guitar: {
    6: [40, 45, 50, 55, 59, 64],
    7: [35, 40, 45, 50, 55, 59, 64],
  },
};
const BPM = 100;
/** Sixteenths: what a text can tell. */
const SLOTS = 16;
const BEATS = 4;

const LINE = /^\s*([A-Ga-g][#b]?\d?)?\s*([|:-][-|0-9hHpPbBrRsSxXtT~v/\\()<>.*=:^ ]*)$/;
const BEFORE: Record<string, TabTechnique> = {
  h: "hammer",
  p: "pull",
  "/": "slide",
  "\\": "slide",
  s: "slide",
  t: "tap",
};
const AFTER: Record<string, TabTechnique> = { b: "bend", "~": "vibrato", v: "vibrato" };

interface Row {
  readonly name: string | undefined;
  readonly text: string;
}

/**
 * Reads a tablature written with characters. It does not say the rhythm: each note goes
 * to the sixteenth where it is drawn. With six lines without names, it is for the
 * instrument of the player. Null when there is no tablature.
 */
export function parseTabText(
  text: string,
  title: string,
  player: InstrumentKind = "bass",
): Song | null {
  const lines = text.replace(/\t/g, " ").split(/\r?\n/);
  const systems: Row[][] = [];
  let current: Row[] = [];
  const close = () => {
    if (USUAL.bass[current.length] || USUAL.guitar[current.length]) systems.push(current);
    current = [];
  };
  for (const line of lines) {
    const match = LINE.exec(line);
    if (match?.[2] && (match[2].match(/-/g)?.length ?? 0) > 2) {
      current.push({ name: match[1], text: match[2].trimEnd() });
    } else close();
  }
  close();
  const [first] = systems;
  if (!first) return null;
  const same = systems.filter(({ length }) => length === first.length);
  const bpm = Number(/(\d{2,3})\s*bpm/i.exec(text)?.[1] ?? BPM);
  const strings = tuningOf(
    first.toReversed().map(({ name }) => name),
    player,
  );
  const bars: SongBar[] = [];
  const notes: SongNote[] = [];
  for (const system of same) {
    for (const [from, to] of barsIn(system)) {
      const at = bars.length * BEATS;
      bars.push({ at, beats: BEATS, bpm });
      system.forEach(({ text }, row) => {
        const string = system.length - 1 - row;
        for (const { column, fret, how } of tokens(text.slice(from, to))) {
          notes.push({
            at: at + (slotOf(column, to - from) * BEATS) / SLOTS,
            length: 0,
            midi: fret === null ? null : (strings[string] ?? 0) + fret,
            place: { string, fret: fret ?? 0 },
            ...(how && { how }),
          });
        }
      });
    }
  }
  if (notes.length === 0) return null;
  notes.sort((a, b) => a.at - b.at);
  const end = bars.length * BEATS;
  return {
    title,
    strings,
    bars,
    // Until the next one: a text has no lengths.
    notes: notes.map((note) => ({
      ...note,
      length: Math.min(BEATS, (notes.find(({ at }) => at > note.at)?.at ?? end) - note.at),
    })),
  };
}

/** The columns between two lines that cross every string. */
function barsIn(rows: readonly Row[]): [from: number, to: number][] {
  const width = Math.max(...rows.map(({ text }) => text.length));
  const isLine = (column: number) =>
    rows.every(({ text }) => column >= text.length || "|:".includes(text[column] ?? "")) ||
    rows.every(({ text }) => text[column] === "|");
  const bars: [number, number][] = [];
  let from = 0;
  for (let column = 0; column <= width; column++) {
    if (column < width && !isLine(column)) continue;
    if (column - from > 2) bars.push([from, column]);
    from = column + 1;
  }
  return bars;
}

/** Many leave a space after the line of the bar. */
function slotOf(column: number, width: number): number {
  for (const margin of [0, 1, 2]) {
    if ((width - margin) % SLOTS !== 0 || width - margin < SLOTS) continue;
    const slot = Math.floor(Math.max(0, column - margin) / ((width - margin) / SLOTS));
    return Math.min(SLOTS - 1, slot);
  }
  return Math.min(SLOTS - 1, Math.round((column / width) * SLOTS));
}

function tokens(text: string) {
  const found: { column: number; fret: number | null; how: TabTechnique | undefined }[] = [];
  for (const match of text.matchAll(/([hHpPsStT/\\]?)(\d{1,2}|[xX])([bB~v]?)/g)) {
    const [, before = "", value = "", after = ""] = match;
    const how = BEFORE[before.toLowerCase()] ?? AFTER[after.toLowerCase()];
    // "5h7": the sign is between two notes, and the second one starts at its number.
    const isJoined = before !== "" && /[\dxX]/.test(text[match.index - 1] ?? "");
    const column = match.index + (isJoined ? before.length : 0);
    found.push({ column, fret: /x/i.test(value) ? null : Number(value), how });
  }
  return found;
}

/** The names say the note but not the octave: the closest to a usual instrument. */
function tuningOf(names: readonly (string | undefined)[], player: InstrumentKind): number[] {
  const other: InstrumentKind = player === "bass" ? "guitar" : "bass";
  const [closest] = [player, other]
    .flatMap((kind) => {
      const usual = USUAL[kind][names.length];
      if (!usual) return [];
      const strings = near(usual, names);
      const away = strings.reduce((sum, midi, i) => sum + Math.abs(midi - (usual[i] ?? 0)), 0);
      return [{ strings, away }];
    })
    .toSorted((a, b) => a.away - b.away);
  return closest?.strings ?? [];
}

function near(open: readonly number[], names: readonly (string | undefined)[]): number[] {
  return open.map((usual, i) => {
    const name = names[i];
    const exact = name && parseNote(name[0]?.toUpperCase() + name.slice(1));
    if (exact) return exact.midi;
    const note = name && parseNote(`${name[0]?.toUpperCase()}${name.slice(1)}1`);
    if (!note) return usual;
    const up = pitchClassOf(note.midi - usual);
    return up < 6 ? usual + up : usual + up - 12;
  });
}
