import { midiToHz } from "./pitch.ts";

/** Seconds that are compared: before the pluck, and after the noise of the pick. */
export const BEFORE_PICK = [-0.17, -0.02] as const;
export const AFTER_PICK = [0.04, 0.19] as const;

/** The overtones that are looked at, and how much each one counts. */
const PARTIALS = [1, 0.8, 0.6, 0.45, 0.35, 0.25];
/** Semitones from the note to each of them. */
const RISES = PARTIALS.map((_, i) => Math.round(12 * Math.log2(i + 1)));
const HIGHEST_HZ = 5000;

/** Strings that beat against each other look like a pluck, but they do not get louder. */
const LOUDER = 1.05;
/** From 0 to 1: how much what grew has to look like one string. */
const STRING_LIKE = 0.5;

const loudness = (samples: Float32Array): number =>
  Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / Math.max(1, samples.length));

/** Whether something was played between two moments, over what was ringing. */
export const gotLouder = (before: Float32Array, after: Float32Array): boolean =>
  loudness(after) > LOUDER * loudness(before);

/** How strong a frequency is, whatever its phase. */
function strengthAt(samples: Float32Array, sampleRate: number, hz: number): number {
  const turn = (2 * Math.PI * hz) / sampleRate;
  const fade = (2 * Math.PI) / samples.length;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  if (samples.length === 0) return 0;
  let [x, y, c, s] = [0, 0, 1, 0];
  for (let i = 0; i < samples.length; i++) {
    const sample = (samples[i] ?? 0) * (0.5 - 0.5 * Math.cos(fade * i));
    x += sample * c;
    y += sample * s;
    [c, s] = [c * cos - s * sin, s * cos + c * sin];
  }
  return Math.hypot(x, y) / samples.length;
}

/**
 * Which of some notes was just plucked, while other strings keep ringing: the one whose
 * overtones grew. Null when nothing that looks like them did.
 */
export function pluckedNote(
  before: Float32Array,
  after: Float32Array,
  sampleRate: number,
  a4Hz: number,
  notes: readonly number[],
): number | null {
  if (!gotLouder(before, after)) return null;
  const lowest = Math.min(...notes);
  const highest = Math.max(...notes) + (RISES.at(-1) ?? 0);
  const grown = new Map<number, number>();
  for (let midi = lowest; midi <= highest; midi++) {
    const hz = midiToHz(midi, a4Hz);
    if (hz > HIGHEST_HZ) break;
    const more = strengthAt(after, sampleRate, hz) - strengthAt(before, sampleRate, hz);
    grown.set(midi, Math.max(0, more));
  }
  const total = Math.hypot(...grown.values());
  if (total === 0) return null;
  let best = { midi: 0, score: 0 };
  for (const midi of notes) {
    let [sum, size] = [0, 0];
    PARTIALS.forEach((weight, i) => {
      const more = grown.get(midi + (RISES[i] ?? 0));
      if (more === undefined) return;
      sum += weight * more;
      size += weight * weight;
    });
    const score = sum / Math.sqrt(size) / total;
    if (score > best.score) best = { midi, score };
  }
  return best.score > STRING_LIKE ? best.midi : null;
}
