import type { MaybeNote } from "./bass-notes.ts";

export interface LiveNote {
  readonly attack: number;
  readonly midi: number;
}

/** Two sounds this close are the same pluck, in seconds. */
const SAME = 0.07;
/** How sure it has to be of a note nobody asked for, and of one that was asked right there. */
const SURE = 0.8;
const SURE_ASKED = 0.25;
/** Surer than this of another note, it is not the one that was asked. */
const CERTAIN = 0.9;
/** Less than this, and what the live detector heard as another note was not there. */
const CONFIRMED = 0.3;
/** What is heard again needs what is around it, in seconds. */
const AROUND = 1.5;

/** The parts of a pass that are worth hearing again, up to so many seconds. */
export function doubtfulParts(
  doubts: readonly number[],
  [from, to]: readonly [number, number],
  longest: number,
): [number, number][] {
  const parts: [number, number][] = [];
  for (const at of doubts.toSorted((a, b) => a - b)) {
    const part: [number, number] = [Math.max(from, at - AROUND), Math.min(to, at + AROUND)];
    if (part[1] <= part[0]) continue;
    const last = parts.at(-1);
    if (last && part[0] <= last[1]) last[1] = part[1];
    else parts.push(part);
  }
  let left = longest;
  return parts.flatMap(([start, end]): [number, number][] => {
    const seconds = Math.min(left, end - start);
    left -= seconds;
    return seconds < AROUND ? [] : [[start, start + seconds]];
  });
}

/** Cuts them, so on a slow phone there is where to stop. */
export const inPieces = (
  parts: readonly (readonly [number, number])[],
  longest: number,
): [number, number][] =>
  parts.flatMap(([from, to]) => {
    const count = Math.ceil((to - from) / longest);
    const each = (to - from) / count;
    return Array.from({ length: count }, (_, i): [number, number] => [
      from + i * each,
      from + (i + 1) * each,
    ]);
  });

/**
 * Puts together what the live detector heard, which has to answer at once, and what a network
 * heard later with all the sound. A right note stays, a wrong one has to be confirmed, and one
 * that was asked for needs less to be believed.
 */
export function settleNotes(
  live: readonly LiveNote[],
  maybe: readonly MaybeNote[],
  /** The parts that were heard again. */
  parts: readonly (readonly [number, number])[],
  isAsked: (attack: number, midi: number) => boolean,
): LiveNote[] {
  const found: (LiveNote & { sure: number })[] = [];
  for (const { at, sure } of maybe) {
    let best = { attack: at, midi: 0, sure: 0 };
    let asked = best;
    for (const [midi, x] of sure) {
      if (x > best.sure) best = { attack: at, midi, sure: x };
      if (x > asked.sure && isAsked(at, midi)) asked = { attack: at, midi, sure: x };
    }
    const chosen = asked.sure >= SURE_ASKED && best.sure < CERTAIN ? asked : best;
    if (chosen !== asked && chosen.sure < SURE) continue;
    const last = found.at(-1);
    if (!last || at - last.attack >= SAME) found.push(chosen);
    else if (chosen.sure > last.sure) found[found.length - 1] = chosen;
  }
  const isNear = (a: number, b: number) => Math.abs(a - b) < SAME;
  const late = found
    .flatMap(({ attack, midi }) => {
      const same = live.find((note) => isNear(note.attack, attack) && note.midi === midi);
      return same ? [attack - same.attack] : [];
    })
    .sort((a, b) => a - b);
  const lag = late[late.length >> 1] ?? 0;
  const kept = live.filter(({ attack, midi }) => {
    if (isAsked(attack, midi)) return true;
    if (!parts.some(([from, to]) => attack >= from && attack <= to)) return true;
    return maybe.some(
      ({ at, sure }) =>
        isNear(at - lag, attack) &&
        [...sure].some(([other, x]) => (other - midi) % 12 === 0 && x >= CONFIRMED),
    );
  });
  const added = found
    .map(({ attack, midi }) => ({ attack: attack - lag, midi }))
    .filter((note) => !kept.some(({ attack }) => isNear(attack, note.attack)));
  return [...kept, ...added].sort((a, b) => a.attack - b.attack);
}
