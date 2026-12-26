import { createFft, type MaybeNote, oddsOf, TAKE_RATE } from "./bass-notes.ts";
import { answerOf, type HearingModel } from "./heard-notes.ts";
import { midiToHz } from "./pitch.ts";

/** Overtones that are followed. */
const OVERTONES = [1, 2, 3, 4, 5, 6, 8];
const SIZE = 8192;
/** Of each look, in samples: a tenth of a second. */
const LENGTH = 1600;
/** An overtone may be this far from its place, as a part of it. */
const AWAY = 0.018;
/** When to look, from a pluck, in seconds: twice before it, as it starts, once it sounds and later. */
const LOOKS = [-0.2, -0.11, 0.01, 0.06, 0.16] as const;
/** Quieter than this is silence. */
const FLOOR = 1e-5;
/** What an overtone may have fallen or grown, in decibels. */
const [FALLEN, GROWN] = [-20, 30];
/** How much more than before an overtone sounds to say that it grew. */
const MORE = 1.4;
/** What the network says is barely possible, and what is almost certain. */
const POSSIBLE = 0.03;
const CERTAIN = 0.5;
/** A pluck of the live detector is this close, in seconds. */
const SAME_PLUCK = 0.05;

export const FOLLOWED_INPUTS = 14;

const decibels = (now: number, before: number) => 20 * Math.log10((now + FLOOR) / (before + FLOOR));
const lengthOf = (values: ArrayLike<number>, from = 0) => {
  let sum = 0;
  for (let i = from; i < values.length; i++) sum += (values[i] ?? 0) ** 2;
  return Math.sqrt(sum);
};

/** What each overtone of a note does around a pluck: a new one grows, and an old one fades. */
function createFollower(sound: Float32Array, a4Hz: number) {
  const fft = createFft(SIZE);
  /** The highest place with something of a bass. */
  const places = 1000;
  return (at: number) => {
    const pictures = LOOKS.map((look) => {
      const from = Math.max(0, Math.round((at + look) * TAKE_RATE));
      return fft(sound, from, LENGTH).slice(0, places);
    });
    const whole = pictures.map((picture) => lengthOf(picture, 20));
    return (midi: number): number[] => {
      const [older, before, early, now, later] = pictures.map((picture) =>
        OVERTONES.map((overtone) => {
          const place = (midiToHz(midi, a4Hz) * overtone * SIZE) / TAKE_RATE;
          let most = 0;
          if (place > places - 10) return most;
          const last = Math.ceil(place * (1 + AWAY));
          for (let i = Math.floor(place * (1 - AWAY)); i <= last; i++) {
            most = Math.max(most, picture[i] ?? 0);
          }
          return most;
        }),
      ) as [number[], number[], number[], number[], number[]];
      const loud = lengthOf(now);
      const growth = (then: readonly number[]) =>
        then.reduce((sum, x, i) => {
          const weight = ((now[i] ?? 0) / (loud + 1e-9)) ** 2;
          return sum + weight * Math.max(FALLEN, Math.min(GROWN, decibels(x, before[i] ?? 0)));
        }, 0);
      return [
        growth(now) / 10,
        growth(early) / 10,
        decibels(loud, lengthOf(before)) / 10,
        decibels(lengthOf(later), loud) / 10,
        decibels(lengthOf(before), lengthOf(older)) / 10,
        Math.log10(loud + FLOOR),
        now.filter((x, i) => x > MORE * (before[i] ?? 0)).length / OVERTONES.length,
        loud / ((whole[3] ?? 0) + 1e-9),
        decibels(whole[3] ?? 0, whole[1] ?? 0) / 10,
      ];
    };
  };
}
/** Where the loudness is among what is followed. */
const LOUDNESS = 5;

export interface FollowedNote {
  readonly at: number;
  readonly midi: number;
  readonly inputs: Float32Array;
}

/** What is known of each note that may be there. */
export async function followNotes(
  /** At `TAKE_RATE`. */
  sound: Float32Array,
  maybe: readonly MaybeNote[],
  plucks: readonly { readonly at: number; readonly midi: number | null }[],
  a4Hz: number,
  rest: () => Promise<void> = async () => {},
): Promise<FollowedNote[]> {
  const follow = createFollower(sound, a4Hz);
  const all = [];
  for (const [i, { at, sure }] of maybe.entries()) {
    if (i % 20 === 0) await rest();
    const pluck = plucks.find((each) => Math.abs(each.at - at) < SAME_PLUCK);
    const heard = pluck && pluck.midi !== null ? Math.round(pluck.midi) : null;
    const possible = [...sure].filter(([midi, x]) => x > POSSIBLE || midi === heard);
    if (possible.length === 0) continue;
    const most = Math.max(...possible.map(([, x]) => x));
    const around = follow(at);
    for (const [midi, x] of possible) {
      const known = [
        oddsOf(x),
        x === most ? 1 : 0,
        pluck ? 1 : 0,
        midi === heard ? 1 : 0,
        heard !== null && midi !== heard ? 1 : 0,
      ];
      all.push({ at, midi, sure: x, known, around: around(midi) });
    }
  }
  const loudness = all
    .filter(({ sure }) => sure > CERTAIN)
    .map(({ around }) => around[LOUDNESS] ?? 0)
    .sort((a, b) => a - b);
  const usual = loudness[loudness.length >> 1] ?? 0;
  return all.map(({ at, midi, known, around }) => ({
    at,
    midi,
    inputs: Float32Array.from([
      ...known,
      ...around.map((x, i) => (i === LOUDNESS ? x - usual : x)),
    ]),
  }));
}

/** Of the answer: alone, it would take out notes that the others heard clearly. */
const TRUST = 0.4;
const sureOf = (odds: number) => 1 / (1 + Math.exp(-odds));

/**
 * Follows the overtones of what may be a note, from before its pluck until it rings. A string
 * that was already sounding, or the noise of a hand, does not grow like a new note (ADR 0041).
 */
export async function checkNotes(
  model: HearingModel,
  sound: Float32Array,
  maybe: readonly MaybeNote[],
  plucks: readonly { readonly at: number; readonly midi: number | null }[],
  a4Hz: number,
  /** Lets the screen breathe. */
  rest: () => Promise<void> = async () => {},
): Promise<MaybeNote[]> {
  const answer = answerOf(model);
  const checked = new Map<number, Map<number, number>>();
  for (const { at, midi, inputs } of await followNotes(sound, maybe, plucks, a4Hz, rest)) {
    const sure = checked.get(at) ?? new Map<number, number>();
    checked.set(at, sure.set(midi, answer(inputs)[0] ?? 0));
  }
  return maybe.map(({ at, sure }) => ({
    at,
    sure: new Map(
      [...sure].map(([midi, heard]) => {
        const followed = checked.get(at)?.get(midi);
        if (followed === undefined) return [midi, heard];
        return [midi, sureOf((1 - TRUST) * oddsOf(heard) + TRUST * oddsOf(followed))];
      }),
    ),
  }));
}
