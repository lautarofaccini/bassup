import type { AudioInput } from "@bassup/audio";
import {
  AFTER_PICK,
  BEFORE_PICK,
  CHORD_TO,
  clearPart,
  createHearing,
  type FittedChord,
  gotLouder,
  type HeardNotes,
  type Hearing,
  type PluckFinger,
  startedNote,
  UP,
} from "@bassup/core";
import { onCleanup } from "solid-js";
import type { Sounding } from "./cues.ts";
import { heardA4 } from "./intonation.ts";
import { instrument, settings, tuning } from "./settings.ts";

/** Seconds of sound to keep: the longest series of chords, played slowly. */
export const CHORD_SECONDS = 45;
/** Another pluck this close belongs to the same strum, in seconds. */
export const SAME_STRUM = 0.3;
/** What is heard this close is the same pluck, in seconds. */
const SAME_PICK = 0.1;
/** The least that tells whether it got louder, in seconds. */
const SHORTEST = 0.02;
/** Until what was just played can be read, in seconds. */
const MARGIN = 0.05;
/** Plucks that are remembered until their sound is read, in seconds. */
const KEPT = 2;
/** Between two strings of a strum, in seconds. */
const ACROSS = 0.012;
/** Of each string: together they are as loud as one. */
const VOLUME = 0.3;

let loaded: Promise<Hearing> | undefined;
/** What tells the notes of a guitar apart. Only who plays one downloads it. */
export const loadHearing = (): Promise<Hearing> => {
  loaded ??= import("@bassup/content/hearing").then(({ HEARING }) => createHearing(HEARING));
  return loaded;
};

type Sound = { readonly samples: Float32Array; readonly sampleRate: number } | null;

/** A strum, once it sounded enough. The sound is null when it cannot be read. */
export interface PlayedStrum {
  readonly attack: number;
  readonly sound: Sound;
  readonly notes: HeardNotes | null;
}

/** The sound around a pluck, that starts some seconds from it. */
const pieceOf =
  ({ samples, sampleRate }: NonNullable<Sound>, from: number) =>
  ([start, end]: readonly [number, number]) =>
    samples.subarray((start - from) * sampleRate, (end - from) * sampleRate);

export function listenStrums(
  input: AudioInput,
  isOn: () => boolean,
  onStrum: (strum: PlayedStrum) => void,
) {
  const from = BEFORE_PICK[0];
  let last = Number.NEGATIVE_INFINITY;
  const stop = listenAttacks(input, isOn, [from, CHORD_TO], (attack, sound, hearing, isLouder) => {
    if (!isLouder) return false;
    if (attack - last < SAME_STRUM) return true;
    if (!sound) {
      onStrum({ attack, sound, notes: null });
      return true;
    }
    const piece = pieceOf(sound, from);
    last = attack;
    const samples = piece(clearPart());
    const notes = hearing?.(piece(BEFORE_PICK), samples, sound.sampleRate, heardA4()) ?? null;
    onStrum({ attack, sound: { ...sound, samples }, notes });
    return true;
  });
  onCleanup(stop);
}

/** Every note of the neck, with this tuning. */
export function notesOfNeck(): number[] {
  const open = tuning().strings.map(({ midi }) => midi);
  const lowest = Math.min(...open);
  const highest = Math.max(...open) + instrument().frets;
  return Array.from({ length: highest - lowest + 1 }, (_, i) => lowest + i);
}

/** Each string that is picked, also while others ring. No note when it cannot be read. */
export function listenPicks(
  input: AudioInput,
  isOn: () => boolean,
  onPick: (attack: number, midi: number | undefined) => void,
) {
  const notes = notesOfNeck();
  const [from, to] = [BEFORE_PICK[0], AFTER_PICK[1]];
  const stop = listenAttacks(input, isOn, [from, to], (attack, sound, hearing, isLouder) => {
    if (!sound || !hearing) {
      onPick(attack, undefined);
      return true;
    }
    const piece = pieceOf(sound, from);
    const heard = hearing(piece(BEFORE_PICK), piece(AFTER_PICK), sound.sampleRate, heardA4());
    const midi = startedNote(heard, notes, isLouder);
    if (midi !== null) onPick(attack, midi);
    return midi !== null || isLouder;
  });
  onCleanup(stop);
}

/**
 * The plucks of a series, heard again now that all its sound is there. What the detector
 * already heard well stays.
 */
export async function hearAgain(
  input: AudioInput,
  [from, to]: readonly [number, number],
  attacks: readonly number[],
  played: readonly { readonly attack: number; readonly midi: number }[],
  isRight: (attack: number, midi: number) => boolean,
): Promise<{ attack: number; midi: number }[]> {
  const [sound, hearing] = await Promise.all([
    input.sound(from, to).catch(() => null),
    loadHearing().catch(() => null),
  ]);
  if (!sound || !hearing) return [...played];
  const { samples, sampleRate } = sound;
  const neck = notesOfNeck();
  const right = played.filter(({ attack, midi }) => isRight(attack, midi));
  const isNear = (a: number, b: number) => Math.abs(a - b) < SAME_PICK / 2;
  const doubtful = attacks.filter((at) => !right.some(({ attack }) => isNear(attack, at)));
  let last = Number.NEGATIVE_INFINITY;
  const again = doubtful.flatMap((attack) => {
    if (attack - last < SAME_PICK) return [];
    const next = attacks.find((at) => at > attack + SAME_PICK / 2) ?? to;
    const piece = ([start, end]: readonly [number, number]) =>
      samples.subarray(
        Math.max(0, attack + start - from) * sampleRate,
        Math.max(0, Math.min(attack + end, next) - from) * sampleRate,
      );
    const isLouder = gotLouderAt(piece, attack, attacks);
    const heard = hearing(piece(BEFORE_PICK), piece(AFTER_PICK), sampleRate, heardA4());
    const midi =
      startedNote(heard, neck, isLouder) ??
      (isLouder ? played.find((note) => isNear(note.attack, attack))?.midi : undefined);
    if (midi === undefined) return [];
    last = attack;
    return [{ attack, midi }];
  });
  return [...right, ...again].sort((a, b) => a.attack - b.attack);
}

/**
 * Anything played on a guitar, also many strings at once, which may not have a note.
 * Returns how to stop.
 */
export function listenPlay(input: AudioInput, onPlay: (attack: number) => void): () => void {
  const from = BEFORE_PICK[0];
  return listenAttacks(
    input,
    () => settings.instrument === "guitar",
    [from, AFTER_PICK[1]],
    (attack, _sound, _hearing, isLouder) => {
      if (isLouder) onPlay(attack);
      return isLouder;
    },
  );
}

/**
 * Whether something was played there. Strings that ring beat against each other, and look
 * like a pluck: what came right after does not count for this one.
 */
function gotLouderAt(
  piece: (range: readonly [number, number]) => Float32Array,
  attack: number,
  attacks: readonly number[],
): boolean {
  const next = attacks.find((at) => at > attack) ?? Number.POSITIVE_INFINITY;
  const [start, end] = AFTER_PICK;
  const until = Math.max(start + SHORTEST, Math.min(end, next - attack));
  return gotLouder(piece(BEFORE_PICK), piece([start, until]));
}

/** Gives the sound around each pluck, from and to some seconds after it. */
function listenAttacks(
  input: AudioInput,
  isOn: () => boolean,
  [from, to]: readonly [number, number],
  /** Gives false when it was not a pluck: what comes right after may be one. */
  onSound: (attack: number, sound: Sound, hearing: Hearing | null, isLouder: boolean) => boolean,
) {
  // Without a connection it may not arrive: the app goes on without it.
  const ready = settings.instrument === "guitar" ? loadHearing().catch(() => null) : null;
  let last = Number.NEGATIVE_INFINITY;
  let closed = false;
  let recent: number[] = [];
  const stop = input.onAttack((attack) => {
    recent = [...recent.filter((at) => at > attack - KEPT), attack];
    if (!isOn()) return;
    const end = attack + to;
    setTimeout(
      async () => {
        const [sound, hearing] = await Promise.all([
          input.sound(attack + from, end).catch(() => null),
          ready,
        ]);
        if (closed || attack - last < SAME_PICK) return;
        const isLouder = !sound || gotLouderAt(pieceOf(sound, from), attack, recent);
        if (onSound(attack, sound, hearing, isLouder)) last = attack;
      },
      1000 * Math.max(0, end + MARGIN - input.now()),
    );
  });
  return () => {
    closed = true;
    stop();
  };
}

/** A chord as a guitar plays it. */
export function chordSounds(
  { places }: FittedChord,
  { at, length, stroke }: { at: number; length: number; stroke?: PluckFinger | null | undefined },
): Sounding[] {
  const { strings } = tuning();
  return (stroke === UP ? places.toReversed() : places).map(({ string, fret }, i) => ({
    at: at + i * ACROSS,
    length,
    midi: (strings[string]?.midi ?? 0) + fret,
    volume: VOLUME,
  }));
}
