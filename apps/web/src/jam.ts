import { type Progression, progressionLibrary, scaleLibrary, scalesFor } from "@bassup/content";
import { type Chord, chordRoot, UNDER_GUITAR, voicing } from "@bassup/core";
import type { Sounding } from "./cues.ts";
import { noteName } from "./names.ts";
import { settings } from "./settings.ts";

/** What is played in this improvisation. */
export interface JamPlan {
  readonly bpm: number;
  readonly click: boolean;
  readonly tonic: number;
  readonly progression: Progression | null;
  /** Semitones to show on the neck. */
  readonly guide: readonly number[];
}

export const RANDOM = "random";

const found = (id: string) => progressionLibrary.find((each) => each.id === id);

/** The scales that go with the chosen chords. */
export function jamScales() {
  const chosen = found(settings.jam.backing);
  return chosen ? scalesFor(chosen.mode) : scaleLibrary;
}

export const jamScale = () =>
  jamScales().find(({ id }) => id === settings.jam.scale) ?? jamScales()[0];

export function planJam(): JamPlan {
  const { bpm, click, backing, tonic, guide } = settings.jam;
  const scale = jamScale();
  const fitting = progressionLibrary.filter(({ mode }) =>
    scalesFor(mode).some(({ id }) => id === scale?.id),
  );
  const random = fitting[Math.floor(Math.random() * fitting.length)];
  return {
    bpm,
    click,
    tonic,
    progression: (backing === RANDOM ? random : found(backing)) ?? null,
    guide: { none: [], tonic: [0], scale: scale?.steps ?? [] }[guide],
  };
}

/** "Am7": a chord has only the first of its two names. */
export const chordName = (tonic: number, chord: Chord): string =>
  noteName(chordRoot(tonic, chord))
    .replace(/ \(.*\)/, "")
    .split("/")[0] + chord.kind;

/** "Am – F – C – G", without the bars that repeat the chord. */
export function progressionName(tonic: number, { chords }: Progression): string {
  const names = chords.map((chord) => chordName(tonic, chord));
  return names.filter((name, i) => name !== names[i - 1]).join(" – ");
}

/** When the guitar strums in a bar, and for how long, in beats. */
const STRUMS = [
  [0, 1.4, 1],
  [1.5, 0.45, 0.7],
  [2, 1.4, 0.9],
  [3.5, 0.45, 0.7],
] as const;
/** Between two strings of a strum, in seconds. */
const ACROSS = 0.012;
const GUITAR = 0.16;

/** The bass under them, when who plays is a guitar: moment and length, in beats. */
const BASS = [
  [0, 1.4],
  [1.5, 0.45],
  [2, 1.9],
] as const;
const BASS_VOLUME = 0.5;
const OCTAVE = 12;

/** A bar of what goes with the player, in seconds from its start. */
export function backingBar(tonic: number, chord: Chord, bpm: number): Sounding[] {
  const beat = 60 / bpm;
  const isGuitar = settings.instrument === "guitar";
  const notes = voicing(tonic, chord, isGuitar ? UNDER_GUITAR : undefined);
  const root = (notes[0] ?? 0) - OCTAVE;
  const bass = BASS.map(([at, length]) => ({
    at: at * beat,
    length: length * beat,
    midi: root,
    volume: BASS_VOLUME,
  }));
  const strums = STRUMS.flatMap(([at, length, force], turn) =>
    (turn % 2 ? notes.toReversed() : notes).map((midi, i) => ({
      at: at * beat + i * ACROSS,
      length: length * beat,
      midi,
      volume: GUITAR * force,
    })),
  );
  return isGuitar ? [...bass, ...strums] : strums;
}
