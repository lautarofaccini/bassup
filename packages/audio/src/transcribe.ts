import { BLOCK, type Dsp, type Hearing, REST_BLOCKS } from "./curve.ts";

/** A pluck in a recording. */
export interface HeardPluck {
  /** Seconds from the start of the samples. */
  readonly at: number;
  /** Null for a muted string, which has no note. */
  readonly hz: number | null;
  /** Loudest sample right after it. */
  readonly level: number;
}

/** How long a pluck takes to be at its loudest, in seconds. */
const LOUDEST = 0.06;

/** How loud a pluck is. */
export function loudestAfter(
  { samples, sampleRate }: { readonly samples: Float32Array; readonly sampleRate: number },
  at: number,
): number {
  const from = Math.round(at * sampleRate);
  return samples
    .subarray(from, from + LOUDEST * sampleRate)
    .reduce((most, x) => Math.max(most, Math.abs(x)), 0);
}

/** Finds the plucks of a recording, also those without a note. */
export async function findPlucks(
  module: WebAssembly.Module,
  { samples, sampleRate }: { samples: Float32Array; sampleRate: number },
  { minHz, maxHz, isBass }: Hearing,
  gate: number,
): Promise<HeardPluck[]> {
  const dsp = (await WebAssembly.instantiate(module)).exports as unknown as Dsp;
  const stream = dsp.bassup_new(sampleRate, minHz, maxHz, isBass);
  if (!stream) throw new Error("Invalid detection range");
  // The same as the microphone (ADR 0009).
  dsp.bassup_configure(stream, gate, 0.95, 2);
  const plucks: HeardPluck[] = [];
  const add = (attack: number, hz: number | null) => {
    const at = attack / sampleRate;
    plucks.push({ at, hz, level: loudestAfter({ samples, sampleRate }, at) });
  };
  for (let from = 0, block = 1; from + BLOCK <= samples.length; from += BLOCK, block++) {
    const input = new Float32Array(dsp.memory.buffer, dsp.bassup_input(stream), BLOCK);
    input.set(samples.subarray(from, from + BLOCK));
    const found = dsp.bassup_push(stream);
    if (found & 4) add(dsp.bassup_hit_attack(stream), null);
    if (found & 2) add(dsp.bassup_note_attack(stream), dsp.bassup_note_hz(stream));
    if (block % REST_BLOCKS === 0) await new Promise((resolve) => setTimeout(resolve));
  }
  dsp.bassup_free(stream);
  return plucks.sort((a, b) => a.at - b.at);
}
