/** The marks of a written bar. */
export interface Repeats {
  readonly isStart: boolean;
  /** Times that it is played up to here. 0 when it does not go back. */
  readonly times: number;
  /** Turns in which it is played: the first bit is the first one. 0 for all of them. */
  readonly endings: number;
}

/** A broken file may never end. */
const LONGEST = 2000;

/** Which bar comes after which, with the repeats written out. */
export function playOrder(bars: readonly Repeats[]): number[] {
  const order: number[] = [];
  let start = 0;
  let turn = 1;
  const isFor = (endings: number, turn: number) => Math.floor(endings / 2 ** (turn - 1)) % 2 === 1;
  /** Whether a repeat that starts there has a bar only for this turn. */
  const hasEnding = (turn: number) => {
    let isInside = false;
    for (const { endings } of bars.slice(start)) {
      if (endings === 0 && isInside) return false;
      isInside ||= endings !== 0;
      if (isFor(endings, turn)) return true;
    }
    return false;
  };
  for (let i = 0; i < bars.length && order.length < LONGEST; i++) {
    const bar = bars[i];
    if (!bar) break;
    const isAfter = turn > 1 && bar.endings === 0 && (bars[i - 1]?.endings ?? 0) !== 0;
    if (i !== start && (bar.isStart || isAfter)) {
      start = i;
      turn = 1;
    }
    if (bar.endings !== 0 && !isFor(bar.endings, turn)) continue;
    order.push(i);
    if (bar.times === 0) continue;
    if (turn < bar.times || (bar.endings !== 0 && hasEnding(turn + 1))) {
      turn++;
      i = start - 1;
    } else if (bar.endings === 0) {
      start = i + 1;
      turn = 1;
    }
  }
  return order;
}
