/** Close enough to go to the next string, in cents. */
export const IN_TUNE = 5;
/** Off by this much, the notes sound wrong. A hard pluck alone does not. */
const OUT_OF_TUNE = 30;
/** Notes that have to agree before saying that a string is out of tune. */
const ENOUGH = 4;

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

/** Steady reading out of the latest ones, in cents from a note. */
export function centsFrom(midi: number, pitches: readonly number[]): number | null {
  if (pitches.length === 0) return null;
  return 100 * (median(pitches) - midi);
}

/** Farther than this from a string that is in tune, another one was played, in semitones. */
const SAME = 1;
const KNOWN = 0.5;

/**
 * Which string sounds. It stays on one until it is in tune, however far it is. Then it
 * follows the player: the same one, another that is ready, or the next that is not.
 */
export function stringToTune(
  strings: readonly { readonly midi: number }[],
  current: number,
  tuned: readonly number[],
  midi: number,
): number {
  const away = (string: number) => Math.abs(midi - (strings[string]?.midi ?? 0));
  if (!tuned.includes(current) || away(current) <= SAME) return current;
  const known = tuned.find((string) => away(string) <= KNOWN);
  if (known !== undefined) return known;
  const all = strings.map((_, string) => string);
  const next = all.find((string) => !tuned.includes(string));
  return next ?? all.toSorted((a, b) => away(a) - away(b))[0] ?? current;
}

/** Whether the latest right notes of a string are all off to the same side. */
export function isOutOfTune(cents: readonly number[]): boolean {
  const latest = cents.slice(-ENOUGH);
  return (
    latest.length === ENOUGH &&
    (latest.every((each) => each > OUT_OF_TUNE) || latest.every((each) => each < -OUT_OF_TUNE))
  );
}

/** Range to hear a string that may be far from its note, in semitones. */
const REACH = 7;

/** Detection range of the tuner: any string, up to REACH semitones off. */
export function tunerRange(strings: readonly { readonly midi: number }[]): [number, number] {
  const midi = strings.map((string) => string.midi);
  return [Math.max(18, Math.min(...midi) - REACH), Math.max(...midi) + REACH];
}

/** What a poor microphone hears instead of a low string: its harmonics, in semitones. */
const HARMONICS = [12, 19, 24];
/** Between two readings the same string does not move more than this. */
const MOVES = 1;

/**
 * Follows the string that was plucked. As it rings, the microphone of a phone loses the lowest
 * part, and what is left repeats itself like the octave above.
 */
export function createStringFollower() {
  let note: number | null = null;
  return {
    pluck(midi: number) {
      note = midi;
    },
    /** The pitch of the string, or null when it is something else that sounds. */
    read(midi: number): number | null {
      if (note === null) return midi;
      const before = note;
      const real = [0, ...HARMONICS]
        .map((up) => midi - up)
        .find((each) => Math.abs(each - before) <= MOVES);
      if (real === undefined) return null;
      note = real;
      return real;
    },
  };
}
