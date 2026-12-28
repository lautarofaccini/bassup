import { type Instrument, midiAt, type Position, type Tuning } from "./instrument.ts";
import { type PitchClass, pitchClassOf } from "./notation.ts";

/**
 * How far a scale goes: everything under the hand without moving it, two octaves, or a single
 * string from the nut to the octave.
 */
export const REACHES = ["position", "twoOctaves", "string"] as const;
export type Reach = (typeof REACHES)[number];

/** Which note goes after which one: "1 3 2 4 3 5" or "1 2 3 4, 2 3 4 5". */
export const SEQUENCES = { thirds: [0, 2], fours: [0, 1, 2, 3] } as const;
export type Sequence = keyof typeof SEQUENCES;

export interface ScaleNote {
  /** To the lowest root that is asked. It may be below it. */
  readonly semitones: number;
  readonly position: Position;
}

/** Frets that the hand covers, and the most that it can reach. */
const HAND = 4;
const STRETCH = 5;
const OCTAVE = 12;
/** Between two strings. */
const FOURTH = 5;
/** What moving the hand costs, against each fret that it moves. */
const SHIFT = 2;

/** Whether these notes go one after the other in the scale, without missing any. */
const isWhole = (midis: readonly number[], isInside: (midi: number) => boolean) =>
  midis.every((midi, i) => {
    const before = midis[i - 1];
    if (before === undefined) return true;
    for (let between = before + 1; between < midi; between++) if (isInside(between)) return false;
    return true;
  });

/** The notes of a scale as they are played on the neck, from the lowest one. Null when it does not fit. */
export function placeScale(
  instrument: Instrument,
  tuning: Tuning,
  strings: readonly number[],
  root: PitchClass,
  /** Distances to the root, up to the octave. */
  semitones: readonly number[],
  reach: Reach,
  /** Which one of the strings, when it is only one. */
  turn = 0,
): ScaleNote[] | null {
  const degrees = new Set([0, ...semitones].map((each) => each % OCTAVE));
  const isInside = (midi: number) => degrees.has(pitchClassOf(midi - root));
  const at = (string: number, fret: number) => {
    const position = { string, fret };
    const midi = midiAt(instrument, tuning, position);
    return midi !== null && isInside(midi) ? [{ midi, position }] : [];
  };
  const fromRoot = (notes: readonly { midi: number; position: Position }[]) => {
    const low = notes.find(({ midi }) => pitchClassOf(midi) === root)?.midi;
    if (low === undefined) return null;
    return notes.map(({ midi, position }) => ({ semitones: midi - low, position }));
  };

  if (reach === "string") {
    const string = strings[turn % Math.max(1, strings.length)];
    if (string === undefined) return null;
    return fromRoot(
      Array.from({ length: OCTAVE + 1 }, (_, fret) => fret).flatMap((fret) => at(string, fret)),
    );
  }

  const lowest = strings[0];
  const open = lowest === undefined ? undefined : tuning.strings[lowest]?.midi;
  if (open === undefined) return null;
  const rootFret = (((root - open) % OCTAVE) + OCTAVE) % OCTAVE;

  if (reach === "position") {
    /** A string far from the next one, as in a drop tuning, needs some frets more. */
    const wider = (string: number) => {
      const next = tuning.strings[string + 1]?.midi;
      const gap = next === undefined ? FOURTH : next - (tuning.strings[string]?.midi ?? next);
      return Math.max(0, gap - FOURTH);
    };
    // The lowest one that goes: a hand on the first frets is the easiest to see.
    for (const span of [HAND, STRETCH]) {
      for (const home of [rootFret, rootFret + OCTAVE]) {
        for (const from of [home - 1, home, home - 2, home - 3]) {
          if (from < 0) continue;
          const seen = new Set<number>();
          const notes = strings
            .flatMap((string) =>
              Array.from({ length: span + wider(string) }, (_, i) => from + i).flatMap((fret) =>
                at(string, fret),
              ),
            )
            .toSorted((a, b) => a.midi - b.midi)
            .filter(({ midi }) => !seen.has(midi) && seen.add(midi));
          const midis = notes.map(({ midi }) => midi);
          const reaches = (midis.at(-1) ?? 0) - (midis[0] ?? 0) > OCTAVE;
          if (reaches && isWhole(midis, isInside)) return fromRoot(notes);
        }
      }
    }
    return null;
  }

  // Two octaves: the way that moves the hand the least.
  const low = open + rootFret;
  const midis = Array.from({ length: 2 * OCTAVE + 1 }, (_, i) => low + i).filter(isInside);
  interface Way {
    readonly cost: number;
    readonly hand: number;
    readonly path: readonly Position[];
  }
  let ways: Way[] = [{ cost: 0, hand: Math.max(1, rootFret - 1), path: [] }];
  for (const midi of midis) {
    const next = new Map<string, Way>();
    for (const { cost, hand, path } of ways) {
      const before = path.at(-1);
      for (const string of strings) {
        if (before && string < before.string) continue;
        const [found] = at(string, midi - (tuning.strings[string]?.midi ?? 0));
        if (!found) continue;
        const { fret } = found.position;
        const to = fret === 0 ? hand : Math.min(Math.max(hand, fret - HAND + 1), fret);
        const moved = Math.abs(to - hand);
        const total = cost + (moved === 0 ? 0 : SHIFT + moved);
        const key = `${string}/${to}`;
        if (total < (next.get(key)?.cost ?? Number.POSITIVE_INFINITY)) {
          next.set(key, { cost: total, hand: to, path: [...path, found.position] });
        }
      }
    }
    ways = [...next.values()];
  }
  const [best] = ways.toSorted((a, b) => a.cost - b.cost);
  if (!best) return null;
  return best.path.map((position, i) => ({ semitones: (midis[i] ?? low) - low, position }));
}

/** The notes in the order of a sequence, up to the last one. */
export function inSequence<T>(notes: readonly T[], sequence: Sequence): T[] {
  const group = SEQUENCES[sequence];
  const width = Math.max(...group);
  return notes
    .slice(0, Math.max(0, notes.length - width))
    .flatMap((_, from) => group.flatMap((step) => notes[from + step] ?? []));
}
