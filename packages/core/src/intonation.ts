/** The latest notes tell how far the instrument is from its tuning. */
const KEPT = 8;
const ENOUGH = 3;
/** How much they have to agree, from 0 to 1. */
const AGREE = 0.7;
/** Notes that were known, to tell a low string from a high one. */
const KNOWN = 4;
/** Farther than this, in semitones, it is another note. */
export const NEAR = 0.65;

const median = (values: readonly number[]): number =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/**
 * Follows how far the instrument is from its tuning. A string half a semitone low sounds as
 * much like one note as like the one below, and rounding would choose any of them (ADR 0046).
 */
export function createIntonation() {
  let parts: number[] = [];
  let known: number[] = [];
  /** In semitones: negative is low. */
  let offset = 0;

  function measure(): number {
    if (parts.length < ENOUGH) return 0;
    const mean = (of: (angle: number) => number) =>
      parts.reduce((sum, part) => sum + of(2 * Math.PI * part), 0) / parts.length;
    const [x, y] = [mean(Math.cos), mean(Math.sin)];
    if (Math.hypot(x, y) < AGREE) return 0;
    const away = Math.atan2(y, x) / (2 * Math.PI);
    const side = known.length > 0 ? median(known) : offset;
    return [away - 1, away, away + 1]
      .filter((each) => Math.abs(each) <= NEAR)
      .reduce((best, each) => (Math.abs(each - side) < Math.abs(best - side) ? each : best), away);
  }

  return {
    offset: () => offset,
    /** Any note, as a pitch with its fractions. */
    hear(pitch: number) {
      parts = [...parts, pitch - Math.round(pitch)].slice(-KEPT);
      offset = measure();
    },
    /** It was this one. */
    know(pitch: number, midi: number) {
      if (Math.abs(pitch - midi) > NEAR) return;
      known = [...known, pitch - midi].slice(-KNOWN);
      offset = measure();
    },
    /** Which note it is. When it is between two, the one that was asked. */
    read(pitch: number, isAsked: (midi: number) => boolean = () => false): number {
      const real = pitch - offset;
      const nearest = Math.round(real);
      if (isAsked(nearest)) return nearest;
      const other = real < nearest ? nearest - 1 : nearest + 1;
      return Math.abs(real - other) <= NEAR && isAsked(other) ? other : nearest;
    },
    reset() {
      parts = [];
      known = [];
      offset = 0;
    },
  };
}
