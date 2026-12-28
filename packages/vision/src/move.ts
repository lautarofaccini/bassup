import type { Position } from "@bassup/core";
import { type NeckSpot, type Touch, touchOf } from "./neck-view.ts";

/** Where the fingertips of each hand are on the neck, in a picture. */
export interface HandsFrame {
  /** In seconds. */
  readonly at: number;
  readonly hands: readonly (readonly NeckSpot[])[];
}

/** How the hands got from one note to the next. */
export interface Move {
  /** `slide`: the same finger. `finger`: another one. `tap`: the other hand. */
  readonly how: "slide" | "finger" | "tap";
  /** The one on the first note. 1 is the index. */
  readonly finger: number | null;
}

/** When to look, around the change, in seconds. The pictures come late. */
const BEFORE = [-0.35, -0.04] as const;
const AFTER = [0.08, 0.4] as const;
/** Share of the way that a finger has to go to be a slide. Under the other, it stayed. */
const WENT = 0.6;
const STAYED = 0.4;
/** The other hand has to be this much closer to the note, in frets. */
const CLOSER = 0.4;

const middle = (values: readonly number[]) =>
  values.toSorted((a, b) => a - b)[values.length >> 1] ?? 0;

const meanFret = (spots: readonly NeckSpot[]) =>
  spots.reduce((sum, { fret }) => sum + fret, 0) / spots.length;

/** The hand of the frets is the one closer to the nut. */
function handsBetween(frames: readonly HandsFrame[], from: number, to: number) {
  const near = frames
    .filter(({ at }) => at >= from && at <= to)
    .map(({ hands }) => hands.toSorted((a, b) => meanFret(a) - meanFret(b)));
  return [0, 1].map((i) => near.map((hands) => hands[i]).filter((hand) => hand !== undefined));
}

/** The finger is on its place at this moment around a pluck, in seconds. */
const PRESSED = [0.02, 0.28] as const;
/** Farther than this from the place, in frets, it is a guess. */
const NEAR = 1;

/** Which of the places of a note was played. Null when it was not seen well. */
export function seePlace(
  frames: readonly HandsFrame[],
  at: number,
  places: readonly Position[],
): Touch | null {
  const [frets = []] = handsBetween(frames, at + PRESSED[0], at + PRESSED[1]);
  const touch = touchOf(frets, places);
  return touch && touch.distance <= NEAR ? touch : null;
}

/** What it saw of a note: the place that a finger pressed, and where the hand was. */
export function seeNote(
  frames: readonly HandsFrame[],
  at: number,
  places: readonly Position[],
): { place: Position | null; hand: number | null } {
  // That no finger is near does not tell that a string is open: it may be hidden.
  const touch = seePlace(frames, at, places);
  const place = touch && touch.fret > 0 ? touch : null;
  return { place, hand: seeHand(frames, at) ?? handNear(frames, at) };
}

/** A slow computer sees less than one picture for each note: the hand was not far. */
const LATELY = 0.7;

function handNear(frames: readonly HandsFrame[], at: number): number | null {
  const near = frames
    .filter((frame) => frame.hands.length > 0 && Math.abs(frame.at - at) <= LATELY)
    .toSorted((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
  return near ? Math.min(...near.hands.map(meanFret)) : null;
}

/** Whether the hand that plucks played this note on the neck. */
export function isTapped(
  frames: readonly HandsFrame[],
  at: number,
  places: readonly Position[],
): boolean {
  const [frets = [], plucks = []] = handsBetween(frames, at + BEFORE[1], at + AFTER[1]);
  // Once in a while something else looks like a hand.
  if (plucks.length < 2 || 2 * plucks.length < frets.length) return false;
  const pressed = places.filter(({ fret }) => fret > 0);
  const other = touchOf(plucks, pressed)?.distance ?? Number.POSITIVE_INFINITY;
  const usual = touchOf(frets, pressed)?.distance ?? Number.POSITIVE_INFINITY;
  return Number.isFinite(other) && other + CLOSER < usual;
}

/**
 * How a note became another without a pluck. The sound tells which notes, so the camera
 * only follows the finger of the first one. Null when it did not see enough.
 */
export function seeMove(
  frames: readonly HandsFrame[],
  at: number,
  from: readonly Position[],
  to: readonly Position[],
): Move | null {
  if (isTapped(frames, at, to)) return { how: "tap", finger: null };
  const [before = []] = handsBetween(frames, at + BEFORE[0], at + BEFORE[1]);
  const [after = []] = handsBetween(frames, at + AFTER[0], at + AFTER[1]);
  const start = touchOf(before, from);
  if (!start?.finger || after.length === 0) return null;
  const end = to.find(({ string }) => string === start.string);
  if (!end) return null;
  const finger = start.finger - 1;
  const fretOf = (all: readonly (readonly NeckSpot[])[]) =>
    middle(all.map((spots) => spots[finger]?.fret ?? 0));
  const share = (fretOf(after) - fretOf(before)) / (end.fret - start.fret);
  if (share >= WENT) return { how: "slide", finger: start.finger };
  return share <= STAYED ? { how: "finger", finger: start.finger } : null;
}

/** How far a finger went across the strings around a moment, in strings. */
export function seeStretch(
  frames: readonly HandsFrame[],
  at: number,
  places: readonly Position[],
): number | null {
  const [before = []] = handsBetween(frames, at + BEFORE[0], at + BEFORE[1]);
  const [after = []] = handsBetween(frames, at, at + 2 * AFTER[1]);
  const touch = touchOf(before, places);
  if (!touch?.finger || after.length === 0) return null;
  const finger = touch.finger - 1;
  const stringOf = (spots: readonly NeckSpot[]) => spots[finger]?.string ?? 0;
  const rest = middle(before.map(stringOf));
  // Not the farthest one: it may be a mistake.
  const ways = after.map((spots) => Math.abs(stringOf(spots) - rest)).sort((a, b) => a - b);
  return ways[Math.floor(0.8 * (ways.length - 1))] ?? null;
}

/** Where the hand of the frets was after a pluck. Null when it was not in sight. */
export function seeHand(frames: readonly HandsFrame[], at: number): number | null {
  const [frets = []] = handsBetween(frames, at + PRESSED[0], at + PRESSED[1]);
  return frets.length > 0 ? middle(frets.map(meanFret)) : null;
}

/** Part of the way to the other place that the hand has to go. */
const ARRIVED = 0.5;

/**
 * The same note, asked on another string: the sound is the same, so only the hand tells.
 * `then` and `at` are the plucks of both. Null when the camera did not see it.
 */
export function wentTo(
  frames: readonly HandsFrame[],
  then: number,
  at: number,
  from: Position,
  to: Position,
): boolean | null {
  const touch = seePlace(frames, at, [from, to]);
  // An open string needs no finger: it only counts that none is on the other place.
  if (to.fret === 0 || from.fret === 0) return touch && touch.string === to.string;
  if (touch?.isSure && touch.string === to.string) return true;
  const [before, now] = [seeHand(frames, then), seeHand(frames, at)];
  if (before === null || now === null) return touch && touch.string === to.string;
  return (now - before) / (to.fret - from.fret) >= ARRIVED;
}
