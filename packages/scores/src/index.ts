import {
  type InstrumentKind,
  parseTabText,
  playOrder,
  type Song,
  type SongNote,
  type TabTechnique,
} from "@bassup/core";
import { importer, type model, Settings } from "@coderline/alphatab/core";

/** An instrument of a file. */
export interface Part {
  readonly name: string;
  /** Null for what is neither of them, like a piano. */
  readonly instrument: InstrumentKind | null;
  readonly song: Song;
}

export interface ReadScore {
  readonly title: string;
  readonly parts: readonly Part[];
}

const TICKS = 960;
const BPM = 120;
/** General MIDI programs, the first and the last one. */
const PROGRAMS = { guitar: [24, 31], bass: [32, 39] } as const;
/** A bass has nothing over this open string. */
const HIGHEST_OPEN = 50;

function instrumentOf(program: number, strings: readonly number[]): InstrumentKind | null {
  const isOf = (kind: InstrumentKind) =>
    program >= PROGRAMS[kind][0] && program <= PROGRAMS[kind][1];
  if (isOf("bass")) return "bass";
  if (strings.length > 0) return Math.max(...strings) <= HIGHEST_OPEN ? "bass" : "guitar";
  return isOf("guitar") ? "guitar" : null;
}

/**
 * Guitar Pro, MusicXML or plain text, which may not say for what instrument it is.
 * Null when there is nothing to play in it.
 */
export function readScore(
  bytes: Uint8Array,
  fileName: string,
  player: InstrumentKind = "bass",
): ReadScore | null {
  const name = fileName.replace(/\.[^.]*$/, "");
  if (!isScore(bytes)) {
    const song = parseTabText(decode(bytes), name, player);
    const instrument = song && instrumentOf(0, song.strings);
    return song && { title: name, parts: [{ name, instrument, song }] };
  }
  const score = importer.ScoreLoader.loadScoreFromBytes(bytes, new Settings());
  const title = [score.artist, score.title].filter(Boolean).join(" – ") || name;
  const parts = score.tracks.flatMap((track): Part[] => {
    const staff = track.staves[0];
    if (!staff || staff.isPercussion || track.isPercussion) return [];
    const song = songOf(title, score.masterBars, staff);
    if (song.notes.length === 0) return [];
    const instrument = instrumentOf(track.playbackInfo.program, song.strings);
    return [{ name: track.name.trim() || `${track.index + 1}`, instrument, song }];
  });
  return parts.length > 0 ? { title, parts } : null;
}

/** Zip, XML and the formats of Guitar Pro start in their own way. */
function isScore(bytes: Uint8Array): boolean {
  const start = String.fromCharCode(...bytes.slice(0, 40));
  return /^(PK|BCF[SZ]|(ï»¿|þÿ|ÿþ)?\s*<)/.test(start) || start.includes("FICHIER GUITAR");
}

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function songOf(title: string, bars: readonly model.MasterBar[], staff: model.Staff): Song {
  const order = playOrder(
    bars.map((bar) => ({
      isStart: bar.isRepeatStart,
      times: bar.repeatCount,
      endings: bar.alternateEndings,
    })),
  );
  const tempos: number[] = [];
  for (const bar of bars) {
    tempos.push(bar.tempoAutomations[0]?.value ?? tempos.at(-1) ?? BPM);
  }
  const notes: SongNote[] = [];
  let at = 0;
  const songBars = order.map((index) => {
    const beats = (bars[index]?.calculateDuration() ?? 0) / TICKS;
    for (const voice of staff.bars[index]?.voices ?? []) {
      for (const beat of voice.beats) {
        // An ornament takes no time of its own.
        if (beat.graceType !== 0) continue;
        const moment = at + beat.playbackStart / TICKS;
        for (const note of beat.notes) add(notes, note, moment, beat.playbackDuration / TICKS);
      }
    }
    const bar = { at, beats, bpm: tempos[index] ?? BPM };
    at += beats;
    return bar;
  });
  return {
    title,
    strings: staff.tuning.toReversed().map((open) => open + staff.capo),
    bars: songBars,
    notes: notes.sort((a, b) => a.at - b.at),
  };
}

function add(notes: SongNote[], note: model.Note, at: number, length: number) {
  const midi = note.isDead ? null : note.realValue;
  if (note.isTieDestination) {
    const last = notes.findLastIndex(
      (each) => each.midi === midi && Math.abs(each.at + each.length - at) < 0.01,
    );
    const tied = notes[last];
    if (tied) {
      notes[last] = { ...tied, length: at + length - tied.at };
      return;
    }
  }
  const how = techniqueOf(note);
  notes.push({
    at,
    length,
    midi,
    place: note.isStringed ? { string: note.string - 1, fret: note.isDead ? 0 : note.fret } : null,
    ...(how && { how }),
  });
}

function techniqueOf(note: model.Note): TabTechnique | undefined {
  const origin = note.hammerPullOrigin;
  if (origin) return origin.realValue < note.realValue ? "hammer" : "pull";
  if (note.slideOrigin) return "slide";
  if (note.hasBend) return "bend";
  if (note.vibrato !== 0 || note.beat.vibrato !== 0) return "vibrato";
  if (note.beat.tap) return "tap";
  return undefined;
}
