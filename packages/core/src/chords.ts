import { CHORDS, type ChordKind } from "./backing.ts";
import type { Instrument, Position, Tuning } from "./instrument.ts";
import { type PitchClass, pitchClassOf } from "./notation.ts";
import { midiToHz } from "./pitch.ts";

/** How the hand presses a chord on the six strings of a guitar, the lowest first. */
export interface ChordShape {
  readonly id: string;
  readonly chord: ChordKind;
  /** Null for a string that does not sound. */
  readonly frets: readonly (number | null)[];
  /** 1 is the index. Null for an open string, or one that does not sound. */
  readonly fingers: readonly (number | null)[];
}

/** A shape on the neck of the player. The first place has the root. */
export interface FittedChord {
  readonly root: PitchClass;
  readonly chord: ChordKind;
  readonly places: readonly Position[];
  readonly fingers: readonly (number | null)[];
}

/** Distance of each string to the highest one, in the usual tuning. */
const USUAL = [-24, -19, -14, -9, -5, 0];

/** How much lower than usual a drop tuning has its lowest string. */
const DROP = 2;

/**
 * A shape as it sounds with this tuning. Null when a string that it uses is not where
 * the shape expects it. In a drop tuning a power chord is pressed with one finger.
 */
export function fitChord(
  instrument: Instrument,
  tuning: Tuning,
  shape: ChordShape,
): FittedChord | null {
  const extra = tuning.strings.length - USUAL.length;
  const top = tuning.strings.at(-1)?.midi ?? 0;
  if (extra < 0) return null;
  const all = shape.frets.flatMap((fret, i) => {
    if (fret === null) return [];
    const open = tuning.strings[i + extra]?.midi ?? 0;
    const lower = top + (USUAL[i] ?? 0) - open;
    const drops = shape.chord === "5" && i === 0 && lower === DROP;
    const at = drops ? fret + DROP : fret;
    const fits = (lower === 0 || drops) && at <= instrument.frets;
    const finger = shape.fingers[i] ?? null;
    return [{ fits, drops, midi: open + at, finger, string: i + extra, fret: at }];
  });
  const [lowest] = all;
  if (!lowest || all.some(({ fits }) => !fits)) return null;
  return {
    root: pitchClassOf(lowest.midi),
    chord: shape.chord,
    places: all.map(({ string, fret }) => ({ string, fret })),
    fingers: all.map(({ finger }) => (lowest.drops ? 1 : finger)),
  };
}

export interface HeardChord {
  readonly root: PitchClass;
  readonly chord: ChordKind;
}

export interface ChordVerdict {
  readonly right: boolean;
  /** From -1 to 1: how much it sounds like the asked one. */
  readonly likeness: number;
  /** What it sounds like the most. */
  readonly heard: HeardChord;
}

/** From C2 up to E6: over it there are only overtones. */
const LOWEST = 36;
const HIGHEST = 88;
/** Periods of each pitch that are measured: enough to tell it from the one next to it. */
const PERIODS = 34;

/** Semitones from a string to the overtones that sound over it. */
const OVERTONES_OF_ONE = [0, 12, 19, 24, 28, 31, 34, 36, 38, 40, 42, 43, 46, 47, 48];
/** What sounds at least this much, next to the loudest pitch, is not a leak. */
const SOUNDS = 0.12;

/** Whether all that sounds is one string with its overtones. */
function isOneString(strengths: readonly number[]): boolean {
  const enough = SOUNDS * Math.max(...strengths);
  const lowest = strengths.findIndex((strength) => strength > enough);
  return strengths.every(
    (strength, i) =>
      strength <= enough ||
      // A string that is a bit out of tune leaks into the next pitch.
      OVERTONES_OF_ONE.some((up) => Math.abs(i - lowest - up) <= (up > 0 ? 1 : 0)) ||
      i === lowest + 1,
  );
}

/** How much of each of the twelve notes there is in a sound. Null for a string alone. */
export function chromaOf(
  samples: Float32Array,
  sampleRate: number,
  a4Hz: number,
): readonly number[] | null {
  const strengths: number[] = [];
  const chroma = Array<number>(12).fill(0);
  for (let midi = LOWEST; midi <= HIGHEST; midi++) {
    const hz = midiToHz(midi, a4Hz);
    const size = Math.min(samples.length, Math.round((PERIODS * sampleRate) / hz));
    const turn = (2 * Math.PI * hz) / sampleRate;
    const fade = (2 * Math.PI) / size;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    let [x, y, c, s] = [0, 0, 1, 0];
    for (let i = 0; i < size; i++) {
      const sample = (samples[i] ?? 0) * (0.5 - 0.5 * Math.cos(fade * i));
      x += sample * c;
      y += sample * s;
      [c, s] = [c * cos - s * sin, s * cos + c * sin];
    }
    const strength = Math.hypot(x, y) / size;
    strengths.push(strength);
    // Compressed, so that a loud string does not hide the others.
    const pitch = pitchClassOf(midi);
    chroma[pitch] = (chroma[pitch] ?? 0) + Math.sqrt(strength);
  }
  return isOneString(strengths) ? null : chroma;
}

/** Semitones from a string to its overtones, and how strong they are. */
const OVERTONES = [
  [0, 1],
  [7, 0.35],
  [4, 0.2],
] as const;

const notesOf = ({ root, chord }: HeardChord): PitchClass[] =>
  CHORDS[chord].map((semitones) => pitchClassOf(root + semitones));

/** What some notes should look like. */
function templateOf(notes: readonly PitchClass[]): number[] {
  const all = Array<number>(12).fill(0);
  for (const note of notes) {
    for (const [up, strength] of OVERTONES) {
      const pitch = (note + up) % 12;
      all[pitch] = Math.max(all[pitch] ?? 0, strength);
    }
  }
  return all;
}

/** From -1 to 1: how alike two are, whatever they have in common with any sound. */
function likeness(a: readonly number[], b: readonly number[]): number {
  const mean = (list: readonly number[]) => list.reduce((sum, x) => sum + x, 0) / list.length;
  const [ma, mb] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  a.forEach((x, i) => {
    const [p, q] = [x - ma, (b[i] ?? 0) - mb];
    ab += p * q;
    aa += p * p;
    bb += q * q;
  });
  return aa * bb === 0 ? 0 : ab / Math.sqrt(aa * bb);
}

/** Below this it was not a chord, but a knock or many notes at once. */
const CHORD_LIKE = 0.6;
/** Another chord has to look more alike than the asked one by this much. */
const DOUBT = 0.03;

/** The chord that looks the most alike, among all those of some kinds. */
function closest(chroma: readonly number[], kinds: Iterable<ChordKind>) {
  let best = { heard: { root: 0, chord: "" } as HeardChord, score: -1 };
  for (const chord of kinds) {
    for (let root = 0; root < 12; root++) {
      const score = likeness(chroma, templateOf(notesOf({ root, chord })));
      if (score > best.score) best = { heard: { root, chord }, score };
    }
  }
  return best;
}

/** Whether these notes, whatever their chord is called, are what sounds. */
export function soundsLike(
  chroma: readonly number[] | null,
  notes: readonly PitchClass[],
): boolean {
  if (!chroma) return false;
  const own = likeness(chroma, templateOf(notes));
  return own >= CHORD_LIKE && own >= closest(chroma, ["", "m"]).score - DOUBT;
}

/** Whether it sounds like the asked chord. Null when it is not a chord. */
export function judgeChord(
  chroma: readonly number[] | null,
  asked: HeardChord,
): ChordVerdict | null {
  if (!chroma) return null;
  const own = likeness(chroma, templateOf(notesOf(asked)));
  const best = closest(chroma, new Set<ChordKind>(["", "m", asked.chord]));
  if (best.score < CHORD_LIKE) return null;
  const right = own >= CHORD_LIKE && own >= best.score - DOUBT;
  return { right, likeness: own, heard: right ? asked : best.heard };
}
