import type { MaybeNote } from "./bass-notes.ts";
import { quantize, SLOTS_PER_BAR, SLOTS_PER_BEAT } from "./tab.ts";

interface Note {
  readonly at: number;
  readonly midi: number;
}

/** A riff is at least two beats, and at most eight bars. */
const SHORTEST = 2 * SLOTS_PER_BEAT;
const LONGEST = 8 * SLOTS_PER_BAR;
/** Notes that have to come back after a turn, out of all, to call it a riff. */
const COMES_BACK = 0.4;
/** And this many times more than after any other time: one note repeated is not a riff. */
const STANDS_OUT = 1.4;
/** A turn this close to the best one, but shorter, is the riff: the other is many of them. */
const AS_GOOD = 0.04;
/** Notes of a turn that have to be like the others to learn from them. */
const ALIKE = 0.3;
/** What is heard where nothing was, and the most that anything can be sure. */
const SILENT = 0.02;
/** A sound this far from its sixteenth may still be its note, in sixteenths. */
const NEAR = 0.45;
/** How often a place has a note, before knowing anything. */
const USUAL = 0.15;
/** What the other turns do not have weighs less: it may be a variation. */
const VARIATION = 0.3;

const logit = (x: number) => {
  const kept = Math.min(1 - SILENT, Math.max(SILENT, x));
  return Math.log(kept / (1 - kept));
};

/**
 * Whoever practises a riff plays it many times, and what was not clear in one turn was clear in
 * the others. Finds the turn and hears each place again knowing what the rest had there. The
 * notes come back as they were when nothing repeats.
 */
export function hearRiff(
  maybe: readonly MaybeNote[],
  notes: readonly Note[],
  /** Seconds of a sixteenth, and how late the notes are expected. */
  slot: number,
  expected: number,
): Note[] {
  const { slots, delay } = quantize(
    notes.map(({ at }) => at),
    slot,
    expected,
  );
  const bySlot = new Map(notes.map((note, i) => [slots[i] ?? 0, note]));
  const turn = turnOf(bySlot);
  if (turn === null) return [...notes];

  const [first, last] = [slots[0] ?? 0, slots.at(-1) ?? 0];
  /** How late the player was around a sixteenth. */
  const lateAt = (at: number) => {
    const near = slots
      .map((each, i) => ({ away: Math.abs(each - at), late: (notes[i]?.at ?? 0) - each * slot }))
      .toSorted((a, b) => a.away - b.away)
      .slice(0, 5)
      .map(({ late }) => late)
      .sort((a, b) => a - b);
    return near[near.length >> 1] ?? delay;
  };
  const heard = new Map<number, { at: number; sure: Map<number, number> }>();
  for (let at = first; at <= last; at++) {
    const time = at * slot + lateAt(at);
    const sure = new Map<number, number>();
    let closest = time;
    let most = 0;
    for (const each of maybe) {
      if (Math.abs(each.at - time) > NEAR * slot) continue;
      for (const [midi, x] of each.sure) {
        if (x > (sure.get(midi) ?? SILENT)) sure.set(midi, x);
        if (x > most) [most, closest] = [x, each.at];
      }
    }
    heard.set(at, { at: closest, sure });
  }

  const turnAt = (at: number) => Math.floor((at - first) / turn);
  const turns = turnAt(last) + 1;
  const isAlike = Array.from({ length: turns }, (_, one) =>
    Array.from({ length: turns }, (_, other) => {
      if (one === other) return false;
      let [same, all] = [0, 0];
      for (let at = first + one * turn; at < first + (one + 1) * turn; at++) {
        const [a, b] = [bySlot.get(at)?.midi, bySlot.get(at + (other - one) * turn)?.midi];
        if (a === undefined && b === undefined) continue;
        all++;
        if (a === b) same++;
      }
      return all > 0 && same / all >= ALIKE;
    }),
  );

  const found: Note[] = [];
  for (const [at, { at: time, sure }] of heard) {
    const mine = turnAt(at);
    const others = Array.from({ length: turns }, (_, other) => other)
      .filter((other) => isAlike[mine]?.[other])
      .flatMap((other) => heard.get(at + (other - mine) * turn) ?? []);
    if (others.length < 2) {
      const own = bySlot.get(at);
      if (own) found.push(own);
      continue;
    }
    let best = { midi: 0, odds: 0 };
    const midis = new Set([sure, ...others.map((each) => each.sure)].flatMap((s) => [...s.keys()]));
    for (const midi of midis) {
      const sum = others.reduce((total, each) => total + (each.sure.get(midi) ?? SILENT), 0);
      const known = logit((sum + USUAL) / (others.length + 1)) - logit(USUAL);
      const odds = logit(sure.get(midi) ?? SILENT) + (known < 0 ? VARIATION * known : known);
      if (odds > best.odds) best = { midi, odds };
    }
    if (best.odds > 0) found.push({ at: time, midi: best.midi });
  }
  return found;
}

/** How many sixteenths it takes until the same notes come back. Null when they do not. */
function turnOf(bySlot: ReadonlyMap<number, Note>): number | null {
  const all = [...bySlot.keys()];
  const [first, last] = [Math.min(...all), Math.max(...all)];
  const shares: { turn: number; share: number }[] = [];
  // At least three turns: with two, nobody knows which one is right.
  for (
    let turn = SHORTEST;
    turn <= Math.min(LONGEST, (last - first + 1) / 2.5);
    turn += SLOTS_PER_BEAT
  ) {
    let [same, seen] = [0, 0];
    for (const [at, { midi }] of bySlot) {
      if (at + turn > last) continue;
      seen++;
      if (bySlot.get(at + turn)?.midi === midi) same++;
    }
    if (seen > 0) shares.push({ turn, share: same / seen });
  }
  const best = Math.max(0, ...shares.map(({ share }) => share));
  if (best < COMES_BACK) return null;
  const turn = shares.find(({ share }) => share >= best - AS_GOOD)?.turn;
  if (turn === undefined) return null;
  const others = shares.filter((each) => each.turn % turn !== 0).map(({ share }) => share);
  return best >= STANDS_OUT * Math.max(0, ...others) ? turn : null;
}
