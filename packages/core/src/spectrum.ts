import { midiToHz } from "./pitch.ts";

/** The pitches that are looked at: from under a guitar tuned low, up to its overtones. */
export const LOWEST_HEARD = 23;
export const HIGHEST_HEARD = 112;
/** Places per semitone, so that a string a bit out of tune is found too. */
const FINE = 3;
/** Periods of each pitch that are measured: enough to tell it from the one next to it. */
const PERIODS = 34;

/** How strong each semitone is, whatever its phase: the most of its places. */
export function spectrumOf(samples: Float32Array, sampleRate: number, a4Hz: number): Float32Array {
  const spectrum = new Float32Array(HIGHEST_HEARD - LOWEST_HEARD + 1);
  if (samples.length === 0) return spectrum;
  for (let i = 0; i < FINE * spectrum.length; i++) {
    const midi = LOWEST_HEARD + (i - (FINE >> 1)) / FINE;
    const hz = midiToHz(midi, a4Hz);
    if (hz > 0.45 * sampleRate) break;
    const size = Math.min(samples.length, Math.round((PERIODS * sampleRate) / hz));
    const turn = (2 * Math.PI * hz) / sampleRate;
    const fade = (2 * Math.PI) / size;
    // Goertzel, with the window made by another turning pair.
    const twice = 2 * Math.cos(turn);
    const [cos, sin] = [Math.cos(fade), Math.sin(fade)];
    let [a, b, c, s] = [0, 0, 1, 0];
    for (let j = 0; j < size; j++) {
      const now = (samples[j] ?? 0) * (0.5 - 0.5 * c) + twice * a - b;
      b = a;
      a = now;
      [c, s] = [c * cos - s * sin, s * cos + c * sin];
    }
    const strength = Math.sqrt(Math.max(0, a * a + b * b - twice * a * b)) / size;
    const at = Math.floor(i / FINE);
    spectrum[at] = Math.max(spectrum[at] ?? 0, strength);
  }
  return spectrum;
}
