import type { AudioInput } from "./input.ts";

/** Around the pluck, in seconds: a report has the loudest sample of its 43 ms. */
const BEFORE = [-0.25, -0.05] as const;
const AFTER = 0.02;
const KEPT = 2;
/**
 * A string that rings is heard again with up to 1.7 times the level it had. A pluck in the
 * recordings of a real bass gives more than twice.
 */
const LOUDER = 2;

/**
 * Tells whether a string was plucked, or it was only heard again while it rings. `still` is
 * the level of muted strings.
 */
export function watchPlucks(
  { onLevel, now }: Pick<AudioInput, "onLevel" | "now">,
  still: () => number,
) {
  let reports: { at: number; level: number }[] = [];
  const stop = onLevel((level) => {
    const at = now();
    reports.push({ at, level });
    if ((reports[0]?.at ?? at) < at - 2 * KEPT) {
      reports = reports.filter((each) => each.at > at - KEPT);
    }
  });
  const between = (from: number, to: number) =>
    reports.filter(({ at }) => at >= from && at <= to).map(({ level }) => level);
  return {
    stop,
    isPluck(attack: number, level: number): boolean {
      const before = Math.min(...between(attack + BEFORE[0], attack + BEFORE[1]));
      // Nothing to compare with: it is believed.
      if (!Number.isFinite(before) || before < still()) return true;
      const after = Math.max(level, ...between(attack + AFTER, Number.POSITIVE_INFINITY));
      return after >= LOUDER * before;
    },
  };
}
