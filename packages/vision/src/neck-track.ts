import { type FoundNeck, findNeck, followNeck, type Picture } from "./neck-finder.ts";
import type { NeckMarks } from "./neck-view.ts";

/** A place found from nothing needs this score. */
const SURE = 1.5;
/** Part of the lines that has to be in sight to go on from the last place. */
const IN_SIGHT = 0.35;
/** A quick move or a hand in front lasts less than this, in seconds. */
const HOLD = 1.5;
/** With a score under this, it looks everywhere once in a while. */
const DOUBT = 1.7;
const DOUBT_EVERY = 3;
/** The other place has to be this much better. */
const BETTER = 0.25;

/**
 * Follows the neck from picture to picture. Looking everywhere is slow and may be
 * wrong when the hands hide the dots, so it is only for the start and for doubts.
 */
export function createNeckTracker(strings: number, frets: number) {
  let current: NeckMarks | null = null;
  let lastSeen = 0;
  let lastSearch = Number.NEGATIVE_INFINITY;

  function search(picture: Picture, at: number, score: number) {
    lastSearch = at;
    const found = findNeck(picture, strings, frets);
    return found && found.score >= Math.max(SURE, score + BETTER) ? found : null;
  }

  /** `at` is in seconds. Null when it is not in sight. */
  return (picture: Picture, at: number): NeckMarks | null => {
    let next: FoundNeck | null = current && followNeck(picture, current, strings, frets);
    if (next && next.quality < IN_SIGHT) next = null;
    if (next && next.score < DOUBT && at - lastSearch > DOUBT_EVERY) {
      next = search(picture, at, next.score) ?? next;
    }
    if (!next && current && at - lastSeen <= HOLD) return current;
    next ??= search(picture, at, 0);
    if (next) lastSeen = at;
    current = next?.marks ?? null;
    return current;
  };
}
