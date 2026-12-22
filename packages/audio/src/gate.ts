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
