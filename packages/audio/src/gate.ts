/** Plucks have to be this much louder than the usual background noise. */
const ABOVE_NOISE = 2.5;
const LOWEST = 0.0015;
const HIGHEST = 0.1;

export interface Noise {
  readonly noise: number;
  readonly gate: number;
  /** So loud that soft notes would be lost. */
  readonly loud: boolean;
}

/** Uses the median, so a single knock while measuring does not matter. */
export function measureNoise(levels: readonly number[]): Noise {
  const sorted = [...levels].sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const wanted = noise * ABOVE_NOISE;
  return { noise, gate: Math.min(HIGHEST, Math.max(LOWEST, wanted)), loud: wanted > HIGHEST };
}

/** Plucks used to learn how loud the player sounds. */
export const CALIBRATION_NOTES = 3;
/** Quieter than this next to the loudest one, it was not a pluck. */
const SAME_TOUCH = 0.3;
/** Finger noise is far below this share of a normal pluck; soft notes are not. */
const BELOW_PLAYING = 0.2;

/** Levels that belong to real plucks, without finger noise. */
export function realPlucks(levels: readonly number[]): number[] {
  const loudest = Math.max(0, ...levels);
  return levels.filter((level) => level >= SAME_TOUCH * loudest);
}

export interface Loudness {
  /** Usual level of a pluck. */
  readonly playing: number;
  /** Level that a pluck has to pass. */
  readonly gate: number;
  /** Below this the strings count as muted. */
  readonly still: number;
}

export function measurePlaying({ noise, gate }: Noise, levels: readonly number[]): Loudness {
  const sorted = realPlucks(levels).sort((a, b) => a - b);
  const playing = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const wanted = Math.max(gate, BELOW_PLAYING * playing);
  return { playing, gate: wanted, still: Math.max(wanted / 2, 2 * noise) };
}
