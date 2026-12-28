import type { Position } from "@bassup/core";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where the outer strings cross the nut and fret 12, in the picture. */
export interface NeckMarks {
  readonly nutLow: Point;
  readonly nutHigh: Point;
  readonly twelveLow: Point;
  readonly twelveHigh: Point;
  /** Width at the nut, against the one at fret 12. */
  readonly taper?: number;
}

/** The usual one of a bass. */
export const TAPER = 0.75;

/** A place on the neck, also between frets and strings. */
export interface NeckSpot {
  /** 5.0 is the wire of fret 5. */
  readonly fret: number;
  /** 0 is the lowest string. */
  readonly string: number;
  /** Of the finger that is there. */
  readonly bend?: number | undefined;
}

export interface Tip extends Point {
  /** Angle of its middle joint, in degrees. 180 is a straight finger. */
  readonly bend?: number;
}

/** Fingertips of one hand, from the index to the little finger. */
export type Tips = readonly Tip[];

export interface Touch extends Position {
  /** 1 is the index. Null for an open string. */
  readonly finger: number | null;
  /** False when another finger is almost as close to the place. */
  readonly isSure: boolean;
  /** How far the finger was from the position, in frets. */
  readonly distance: number;
}

type Matrix = readonly number[];

/** Solves a square system by elimination. Null when it has no single solution. */
export function solve(rows: number[][]): number[] | null {
  const n = rows.length;
  for (let column = 0; column < n; column++) {
    let best = column;
    for (let row = column + 1; row < n; row++) {
      if (Math.abs(rows[row]?.[column] ?? 0) > Math.abs(rows[best]?.[column] ?? 0)) best = row;
    }
    const pivot = rows[best] as number[];
    rows[best] = rows[column] as number[];
    rows[column] = pivot;
    const head = pivot[column] ?? 0;
    if (Math.abs(head) < 1e-9) return null;
    for (const [i, row] of rows.entries()) {
      if (i === column) continue;
      const times = (row[column] ?? 0) / head;
      for (let j = column; j <= n; j++) row[j] = (row[j] ?? 0) - times * (pivot[j] ?? 0);
    }
  }
  return rows.map((row, i) => (row[n] ?? 0) / (row[i] ?? 1));
}

/** Perspective that takes four points to other four. */
function perspective(from: readonly Point[], to: readonly Point[]): Matrix | null {
  const solved = solve(
    from.flatMap(({ x, y }, i) => {
      const { x: u, y: v } = to[i] as Point;
      return [
        [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
        [0, 0, 0, x, y, 1, -v * x, -v * y, v],
      ];
    }),
  );
  return solved && [...solved, 1];
}

function apply([a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0, i = 0]: Matrix, p: Point) {
  const w = g * p.x + h * p.y + i;
  return { x: (a * p.x + b * p.y + c) / w, y: (d * p.x + e * p.y + f) / w, w };
}

/** Distance from the nut, where fret 12 is 1. */
export const along = (fret: number) => 2 * (1 - 2 ** (-fret / 12));
/** Past the end of the strings there are no frets. */
const fretAt = (distance: number) =>
  distance < 2 ? -12 * Math.log2(1 - distance / 2) : Number.POSITIVE_INFINITY;

/** A finger presses behind the wire, closer to it than to the one before. */
const PRESSED = 0.4;
/** Strings are closer together than frets. */
const STRING_WEIGHT = 0.5;
/** Farther than this from every place where the note is, no finger plays it. */
const REACH = 1.6;

/**
 * A finger that presses is bent, and one that rests to mute lies straighter. In films of
 * open strings, those that rested near a place had 139 degrees or more.
 */
const BENT = 130;

/** The chosen finger has to be this much closer than the others, in frets. */
const CLEAR = 0.2;

export interface NeckView {
  spotOf(point: Point): NeckSpot;
  pointOf(spot: NeckSpot): Point;
}

/** Null when the marks do not make a neck. */
export function createNeckView(marks: NeckMarks, strings: number): NeckView | null {
  const { nutLow, nutHigh, twelveLow, twelveHigh, taper = TAPER } = marks;
  const picture = [nutLow, twelveLow, twelveHigh, nutHigh];
  // Each corner turns to the same side. Otherwise they are out of order or in a line.
  const turns = picture.map((a, i) => {
    const b = picture[(i + 1) % 4] as Point;
    const c = picture[(i + 2) % 4] as Point;
    return Math.sign((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x));
  });
  if (turns[0] === 0 || turns.some((turn) => turn !== turns[0])) return null;
  const edge = (strings - 1) / 2;
  // A neck is narrower at the nut. That is its shape, not how far it is.
  const wideAt = (distance: number) => taper + (1 - taper) * distance;
  const neck = [
    { x: 0, y: -edge * taper },
    { x: 1, y: -edge },
    { x: 1, y: edge },
    { x: 0, y: edge * taper },
  ];
  const toNeck = perspective(picture, neck);
  const toPicture = perspective(neck, picture);
  if (!toNeck || !toPicture) return null;
  const front = Math.sign(apply(toNeck, nutLow).w);
  return {
    spotOf(point) {
      const { x, y, w } = apply(toNeck, point);
      // Behind the camera of this perspective: nowhere on the neck.
      if (Math.sign(w) !== front) return { fret: Number.POSITIVE_INFINITY, string: 0 };
      return { fret: fretAt(x), string: y / wideAt(x) + edge };
    },
    pointOf({ fret, string }) {
      const { x, y } = apply(toPicture, {
        x: along(fret),
        y: (string - edge) * wideAt(along(fret)),
      });
      return { x, y };
    },
  };
}

const middleOf = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Without its angle, the place has to be enough. */
function isBent(spots: readonly (readonly NeckSpot[])[], finger: number): boolean {
  const bends = spots.map((all) => all[finger]?.bend).filter((bend) => bend !== undefined);
  return bends.length === 0 || middleOf(bends) < BENT;
}

/**
 * Which of the places of a note is being played, and with which finger. The sound
 * tells the note, so the camera only has to choose between a few places. The hand
 * comes in many frames, because in each one some finger may be in a wrong place.
 */
export function touchOf(
  spots: readonly (readonly NeckSpot[])[],
  positions: readonly Position[],
): Touch | null {
  if (spots.length === 0) return null;
  const fingers = spots[0]?.length ?? 0;
  const open = positions.find(({ fret }) => fret === 0);
  let best: Touch | null = null;
  for (const { string, fret } of positions) {
    if (fret === 0) continue;
    const distances = Array.from({ length: fingers }, (_, i) =>
      middleOf(
        spots.map((all) => {
          const spot = all[i] as NeckSpot;
          return Math.hypot(spot.fret - (fret - PRESSED), STRING_WEIGHT * (spot.string - string));
        }),
      ),
    );
    const [first = Number.POSITIVE_INFINITY, second = Number.POSITIVE_INFINITY] = [
      ...distances,
    ].sort((a, b) => a - b);
    if (first >= (best?.distance ?? REACH)) continue;
    const finger = distances.indexOf(first) + 1;
    best = { string, fret, finger, isSure: second - first >= CLEAR, distance: first };
  }
  // The string may be open under a hand that only rests on it.
  if (open && best?.finger && !isBent(spots, best.finger - 1)) return null;
  return best ?? (open ? { ...open, finger: null, isSure: true, distance: 0 } : null);
}
