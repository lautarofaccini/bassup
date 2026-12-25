/** Seconds that are compared: before the pluck, and after the noise of the pick. */
export const BEFORE_PICK = [-0.17, -0.02] as const;
export const AFTER_PICK = [0.04, 0.19] as const;

/** Strings that beat against each other look like a pluck, but they do not get louder. */
const LOUDER = 1.05;

const loudness = (samples: Float32Array): number =>
  Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / Math.max(1, samples.length));

/** Whether something was played between two moments, over what was ringing. */
export const gotLouder = (before: Float32Array, after: Float32Array): boolean =>
  loudness(after) > LOUDER * loudness(before);
