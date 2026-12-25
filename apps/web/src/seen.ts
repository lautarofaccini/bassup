import { type Finger, isOtherFinger, type Position, positionsOf } from "@bassup/core";
import type { Touch } from "@bassup/vision";
import { wentTo } from "@bassup/vision/move";
import { sight } from "./camera.ts";
import { instrument, tuning } from "./settings.ts";

/** The finger has to stay this long on its place to be seen, in seconds. */
export const FINGER_STAYS = 0.3;

/** Where the camera saw a note. Null when it did not see it well. */
export const seenAt = (attack: number, midi: number): Touch | null =>
  sight()?.touch(attack, positionsOf(instrument(), tuning(), midi)) ?? null;

/** Whether the hand went from a place to the same note on another string. Null: not seen. */
export const wentToString = (
  then: number,
  attack: number,
  from: Position,
  to: Position,
): boolean | null => wentTo(sight()?.frames(then) ?? [], then, attack, from, to);

/** The finger that pressed a note, when it is surely not the one asked. */
export function otherFinger(
  attack: number,
  place: Position | undefined,
  asked: Finger | 0 | null | undefined,
): Finger | null {
  if (!asked || !place) return null;
  const finger = sight()?.touch(attack, [place])?.finger;
  return finger && isOtherFinger(finger, asked) ? (finger as Finger) : null;
}
