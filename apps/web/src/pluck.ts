/** How a string is started. */
export type Touch = "pluck" | "legato" | "muted" | "slap";

/** Seconds that a string takes to fall to a thousandth. The low ones ring longer. */
const ringOf = (hz: number) => Math.min(7, Math.max(1.6, 420 / hz));
const PEAK = 0.9;
/** Small speakers do not play the lowest notes, but they do play their overtones. */
const DRIVE = 2.2;

/** A string, by Karplus and Strong: a short noise that goes around and loses its edge. */
export function pluckString(
  hz: number,
  seconds: number,
  sampleRate: number,
  touch: Touch = "pluck",
): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.ceil(seconds * sampleRate));
  const period = sampleRate / hz;
  // The average of two samples is half a sample late.
  const size = Math.max(2, Math.floor(period - 0.5));
  const rest = period - 0.5 - size;
  const tune = (1 - rest) / (1 + rest);
  const line = new Float32Array(size);
  // Always the same noise: the same note sounds the same.
  let seed = 22222;
  const soft = { pluck: 0.55, legato: 0.85, muted: 0.6, slap: 0.15 }[touch];
  let smooth = 0;
  for (let i = 0; i < size; i++) {
    seed = (seed * 16807) % 2147483647;
    smooth = soft * smooth + (1 - soft) * (seed / 1073741823.5 - 1);
    line[i] = smooth;
  }
  // Plucked at a sixth of the string.
  const from = Math.max(1, Math.round(size / 6));
  const start = line.map((x, i) => x - (line[(i + size - from) % size] ?? 0));
  line.set(start);
  const loss = 10 ** (-3 / (hz * (touch === "muted" ? 0.09 : ringOf(hz))));
  let before = 0;
  let [last, out] = [0, 0];
  let loudest = 1e-9;
  for (let i = 0; i < samples.length; i++) {
    const at = i % size;
    const now = line[at] ?? 0;
    const average = loss * 0.5 * (now + before);
    before = now;
    // An all-pass filter gives the part of a sample that is missing.
    out = tune * (average - out) + last;
    last = average;
    line[at] = out;
    samples[i] = now;
    loudest = Math.max(loudest, Math.abs(now));
  }
  const level = Math.tanh(DRIVE);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (PEAK * Math.tanh((DRIVE * (samples[i] ?? 0)) / loudest)) / level;
  }
  return samples;
}
