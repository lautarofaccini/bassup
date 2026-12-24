/** Plucks have to be this much louder than the usual background noise. */
const ABOVE_NOISE = 2.5;
const LOWEST = 0.0015;
const HIGHEST = 0.1;

export interface Noise {
  readonly noise: number;
  readonly gate: number;
}

/** Uses the median, so a single knock while measuring does not matter. */
export function measureNoise(levels: readonly number[]): Noise {
  const sorted = [...levels].sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length / 2)] ?? 0;
  return { noise, gate: Math.min(HIGHEST, Math.max(LOWEST, noise * ABOVE_NOISE)) };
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
  /** The noise is so close to the plucks that soft notes would be lost. */
  readonly noisy: boolean;
}

export function measurePlaying({ noise, gate }: Noise, levels: readonly number[]): Loudness {
  const sorted = realPlucks(levels).sort((a, b) => a - b);
  const playing = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const enough = BELOW_PLAYING * playing;
  const wanted = Math.max(gate, enough);
  return { playing, gate: wanted, still: Math.max(wanted / 2, 2 * noise), noisy: gate > enough };
}

/** This much louder than before, the noise says nothing about the old room. */
const SAME_ROOM = 1.5;

/** Whether what was learned another day still works with the noise of now. */
export function stillApplies(noise: Noise, before: { playing: number; noise: number }): boolean {
  return !measurePlaying(noise, [before.playing]).noisy || noise.noise <= SAME_ROOM * before.noise;
}

const LATEST_NOTES = 8;
const ENOUGH_NOTES = 4;
/** Smaller changes are the touch of the player, not another volume. */
const CHANGED = 1.4;

/**
 * After a few very loud notes, like tapping, a pluck of this share of the usual
 * one before still has to be heard: from it comes the way back.
 */
const STILL_HEARD = 0.5;
/** This many loud notes in a row are another volume, not a technique. */
const LOUDER_NOTES = 24;

/** Follows how loud the player sounds. Returns the new loudness when it changes. */
export function followLoudness(noise: Noise, start: Loudness): (level: number) => Loudness | null {
  let current = start;
  let latest: number[] = [];
  let loud = 0;
  return (level) => {
    loud++;
    latest = [...latest, level].slice(-LATEST_NOTES);
    if (realPlucks(latest).length < ENOUGH_NOTES) return null;
    const now = measurePlaying(noise, latest);
    const change = now.playing / current.playing;
    if (change < CHANGED && change > 1 / CHANGED) {
      if (loud < LOUDER_NOTES || current.gate >= now.gate) return null;
      current = now;
      return now;
    }
    loud = 0;
    const gate = Math.min(now.gate, Math.max(noise.gate, STILL_HEARD * current.playing));
    current = { ...now, gate, still: Math.max(gate / 2, 2 * noise.noise) };
    return current;
  };
}

/** Reports, 43 ms each, of a string that sounds under the gate. */
const UNDER_GATE = 45;
const CLEAR = 0.8;
/** Without any note for this long, in seconds, the volume may be another. */
const NOTHING_HEARD = 30;

/** Until the first note: tells whether the player may be sounding too low to be heard. */
export function watchUnheard(noise: Noise, start: number) {
  let sounding = 0;
  return ({ level, clarity }: { level: number; clarity: number }, now: number): boolean => {
    if (level > noise.gate && clarity > CLEAR) sounding++;
    return sounding >= UNDER_GATE || now - start > NOTHING_HEARD;
  };
}
