import type { AudioInput } from "@bassup/audio";
import {
  AFTER_PICK,
  BEFORE_PICK,
  CHORD_FROM,
  CHORD_LENGTH,
  type FittedChord,
  gotLouder,
  type PluckFinger,
  pluckedNote,
  UP,
} from "@bassup/core";
import { onCleanup } from "solid-js";
import type { Sounding } from "./cues.ts";
import { instrument, settings, tuning } from "./settings.ts";

/** Seconds of sound to keep: the longest series of chords, played slowly. */
export const CHORD_SECONDS = 45;
/** Another pluck this close belongs to the same strum, in seconds. */
export const SAME_STRUM = 0.3;
/** What is heard this close is the same pluck, in seconds. */
const SAME_PICK = 0.1;
/** Until what was just played can be read, in seconds. */
const MARGIN = 0.05;
/** Between two strings of a strum, in seconds. */
const ACROSS = 0.012;
/** Of each string: together they are as loud as one. */
const VOLUME = 0.3;

/** A strum, once it sounded enough. The sound is null when it cannot be read. */
export interface PlayedStrum {
  readonly attack: number;
  readonly sound: { readonly samples: Float32Array; readonly sampleRate: number } | null;
}

type Sound = PlayedStrum["sound"];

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
  const [from, to] = [BEFORE_PICK[0], CHORD_FROM + CHORD_LENGTH];
  let last = Number.NEGATIVE_INFINITY;
  const stop = listenAttacks(input, isOn, [from, to], (attack, sound) => {
    if (attack - last < SAME_STRUM) return;
    if (!sound) return onStrum({ attack, sound });
    const piece = pieceOf(sound, from);
    // The strings of the last chord beat against each other.
    if (!gotLouder(piece(BEFORE_PICK), piece(AFTER_PICK))) return;
    last = attack;
    onStrum({ attack, sound: { ...sound, samples: piece([CHORD_FROM, to]) } });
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

/** One string while the others keep ringing. No note when the sound cannot be read. */
export function listenPicks(
  input: AudioInput,
  isOn: () => boolean,
  onPick: (attack: number, midi: number | undefined) => void,
) {
  const notes = notesOfNeck();
  const [from, to] = [BEFORE_PICK[0], AFTER_PICK[1]];
  const stop = listenAttacks(input, isOn, [from, to], (attack, sound) => {
    if (!sound) return onPick(attack, undefined);
    const { sampleRate } = sound;
    const piece = pieceOf(sound, from);
    const [before, after] = [piece(BEFORE_PICK), piece(AFTER_PICK)];
    const midi = pluckedNote(before, after, sampleRate, tuning().a4Hz, notes);
    if (midi !== null) onPick(attack, midi);
  });
  onCleanup(stop);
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
    (attack, sound) => {
      const piece = sound && pieceOf(sound, from);
      if (!piece || gotLouder(piece(BEFORE_PICK), piece(AFTER_PICK))) onPlay(attack);
    },
  );
}

/** Gives the sound around each pluck, from and to some seconds after it. */
function listenAttacks(
  input: AudioInput,
  isOn: () => boolean,
  [from, to]: readonly [number, number],
  onSound: (attack: number, sound: Sound) => void,
) {
  let last = Number.NEGATIVE_INFINITY;
  let closed = false;
  const stop = input.onAttack((attack) => {
    if (!isOn() || attack - last < SAME_PICK) return;
    last = attack;
    const end = attack + to;
    setTimeout(
      async () => {
        const sound = await input.sound(attack + from, end).catch(() => null);
        if (!closed) onSound(attack, sound);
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
