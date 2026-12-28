export const BLOCK = 128;
/** Blocks between two looks at the screen, so it does not freeze. */
export const REST_BLOCKS = 200;

/** What sounds at a moment of a recording. */
export interface CurvePoint {
  /** Seconds from the start of the samples. */
  readonly at: number;
  /** 0 when nothing has a pitch. */
  readonly hz: number;
  readonly clarity: number;
  /** Loudest sample since the point before. */
  readonly level: number;
}

/** What the detector has to know of the configured instrument. */
export interface Hearing {
  readonly minHz: number;
  readonly maxHz: number;
  /** A bass and a guitar are heard in different ways. */
  readonly isBass: boolean;
}

export interface Dsp {
  readonly memory: WebAssembly.Memory;
  bassup_new(sampleRate: number, minHz: number, maxHz: number, isBass: boolean): number;
  bassup_free(stream: number): void;
  bassup_input(stream: number): number;
  bassup_push(stream: number): number;
  bassup_configure(stream: number, gate: number, minClarity: number, stable: number): void;
  bassup_hz(stream: number): number;
  bassup_clarity(stream: number): number;
  bassup_note_attack(stream: number): number;
  bassup_note_hz(stream: number): number;
  bassup_hit_attack(stream: number): number;
  bassup_attack(stream: number): number;
}

/** Follows the pitch of a recording, about 190 times per second. */
export async function pitchCurve(
  module: WebAssembly.Module,
  { samples, sampleRate }: { samples: Float32Array; sampleRate: number },
  { minHz, maxHz, isBass }: Hearing,
): Promise<CurvePoint[]> {
  const dsp = (await WebAssembly.instantiate(module)).exports as unknown as Dsp;
  const stream = dsp.bassup_new(sampleRate, minHz, maxHz, isBass);
  if (!stream) throw new Error("Invalid detection range");
  // A pluck shortens what it listens to. Here the whole sound is followed.
  dsp.bassup_configure(stream, 2, 1, 1);
  const curve: CurvePoint[] = [];
  let level = 0;
  for (let from = 0, block = 1; from + BLOCK <= samples.length; from += BLOCK, block++) {
    const input = new Float32Array(dsp.memory.buffer, dsp.bassup_input(stream), BLOCK);
    input.set(samples.subarray(from, from + BLOCK));
    for (const x of input) level = Math.max(level, Math.abs(x));
    if (dsp.bassup_push(stream) & 1) {
      curve.push({
        at: (from + BLOCK) / sampleRate,
        hz: dsp.bassup_hz(stream),
        clarity: dsp.bassup_clarity(stream),
        level,
      });
      level = 0;
    }
    if (block % REST_BLOCKS === 0) await new Promise((resolve) => setTimeout(resolve));
  }
  dsp.bassup_free(stream);
  return curve;
}
