import { createFft, findRises, type MaybeNote, TAKE_RATE, toTakeRate } from "./bass-notes.ts";
import { midiToHz } from "./pitch.ts";

/** The weights of a layer, in a byte each: every row has its own scale. */
export interface PackedWeights {
  readonly shape: readonly number[];
  readonly scales: readonly number[];
  /** In base 64. */
  readonly bytes: string;
}

/** A network that hears each rise next to the ones around it (ADR 0042). */
export type LineModel = Readonly<Record<string, PackedWeights>>;

/** When to look around a rise and for how long, in seconds. */
export const LOOKS = [
  [-0.35, 0.15],
  [-0.2, 0.15],
  [-0.11, 0.1],
  [-0.065, 0.06],
  [-0.02, 0.06],
  [0, 0.06],
  [0.03, 0.06],
  [0.01, 0.1],
  [0.02, 0.17],
  [0.09, 0.1],
  [0.17, 0.15],
  [0.3, 0.2],
] as const;
/** The looks at the note itself, which tell how loud it is. */
const [SOUNDS, SOUNDED] = [5, 10];
/** Semitones that are looked at, from the lowest one. */
export const LOWEST_LOOK = 17;
export const LOOKED = 96;
/** Notes that it tells apart: from under a low B to the last fret of a high C. */
export const LOWEST_LINE = 22;
const HEARD = 49;
/** Semitones under a note that count to tell it. */
const UNDER = 20;
const SIZE = 8192;
/** A string may be this far from its pitch, in semitones. */
const MISTUNED = 0.33;
const LEAK = 0.01;
/** Rises between two pauses for the screen. */
const AT_ONCE = 10;

/** How strong each semitone is, in every look around a moment. One look after the other. */
export function createLooks(a4Hz: number) {
  const fft = createFft(SIZE);
  const placeOf = (midi: number) => (midiToHz(midi, a4Hz) * SIZE) / TAKE_RATE;
  const places = Array.from({ length: LOOKED }, (_, i) => [
    placeOf(LOWEST_LOOK + i - MISTUNED),
    placeOf(LOWEST_LOOK + i + MISTUNED),
  ]) as [number, number][];
  return (sound: Float32Array, at: number, into = new Float32Array(LOOKS.length * LOOKED)) => {
    into.fill(0);
    for (const [look, [from, seconds]] of LOOKS.entries()) {
      const length = Math.round(seconds * TAKE_RATE);
      const start = Math.round((at + from) * TAKE_RATE);
      if (start + length <= 0 || start >= sound.length) continue;
      const strengths = fft(sound, start, length);
      const strengthAt = (place: number) => {
        const low = Math.floor(place);
        const [a = 0, b = 0] = [strengths[low], strengths[low + 1]];
        return a + (place - low) * (b - a);
      };
      for (const [i, [low, high]] of places.entries()) {
        if (high > strengths.length - 2) break;
        let most = Math.max(strengthAt(low), strengthAt(high));
        for (let k = Math.ceil(low); k <= high; k++) most = Math.max(most, strengths[k] ?? 0);
        into[look * LOOKED + i] = most;
      }
    }
    return into;
  };
}

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base 64: four digits are three bytes. */
function readBytes(text: string): Int8Array {
  const digits = text.replace(/=+$/, "");
  const bytes = new Int8Array(Math.floor((digits.length * 3) / 4));
  let [bits, held, at] = [0, 0, 0];
  for (const digit of digits) {
    bits = ((bits << 6) | DIGITS.indexOf(digit)) & 0xffff;
    held += 6;
    if (held < 8) continue;
    held -= 8;
    bytes[at++] = bits >> held;
  }
  return bytes;
}

/** Back to numbers, row after row. */
function unpack({ shape, scales, bytes }: PackedWeights): Float32Array {
  const row = shape.slice(1).reduce((all, each) => all * each, 1);
  return Float32Array.from(
    readBytes(bytes),
    (byte, i) => byte * (scales[Math.floor(i / row)] ?? 0),
  );
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const leaky = (x: number) => (x > 0 ? x : LEAK * x);

interface Layer {
  readonly weights: Float32Array;
  readonly biases: Float32Array;
  readonly inputs: number;
  readonly outputs: number;
}

function readLayer(model: LineModel, name: string, weight = "weight", bias = "bias"): Layer {
  const [weights, biases] = [model[`${name}.${weight}`], model[`${name}.${bias}`]];
  if (!weights || !biases) throw new Error(`The model has no ${name}`);
  const [outputs = 0, ...rest] = weights.shape;
  return {
    weights: unpack(weights),
    biases: unpack(biases),
    inputs: rest.reduce((all, each) => all * each, 1),
    outputs,
  };
}

/** Writes in `into` what a layer answers, before its bend. */
function pass(
  { weights, biases, inputs, outputs }: Layer,
  values: Float32Array,
  into: Float32Array,
) {
  for (let row = 0; row < outputs; row++) {
    let sum = biases[row] as number;
    const start = row * inputs;
    for (let i = 0; i < inputs; i++) {
      sum += (weights[start + i] as number) * (values[i] as number);
    }
    into[row] = sum;
  }
}

/** Goes over the rises in one way, with a memory of the ones before. */
function createMemory(model: LineModel, way: "" | "_reverse") {
  const fromInputs = readLayer(model, "g", `weight_ih_l0${way}`, `bias_ih_l0${way}`);
  const fromMemory = readLayer(model, "g", `weight_hh_l0${way}`, `bias_hh_l0${way}`);
  const size = fromMemory.inputs;
  const news = new Float32Array(3 * size);
  const olds = new Float32Array(3 * size);
  return {
    size,
    step(values: Float32Array, memory: Float32Array) {
      pass(fromInputs, values, news);
      pass(fromMemory, memory, olds);
      for (let i = 0; i < size; i++) {
        const reset = sigmoid((news[i] as number) + (olds[i] as number));
        const keep = sigmoid((news[size + i] as number) + (olds[size + i] as number));
        const now = Math.tanh(
          (news[2 * size + i] as number) + reset * (olds[2 * size + i] as number),
        );
        memory[i] = (1 - keep) * now + keep * (memory[i] as number);
      }
    },
  };
}

/** Where four fifths of the values are below. */
function usualOf(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const place = 0.8 * (sorted.length - 1);
  const [low = 0, high = 0] = [sorted[Math.floor(place)], sorted[Math.ceil(place)]];
  return low + (place - Math.floor(place)) * (high - low);
}

/** What a rise is, before knowing what is around it. */
function createEar(model: LineModel) {
  const filter = readLayer(model, "c");
  const mix = readLayer(model, "p");
  const others = readLayer(model, "q");
  const reach = filter.inputs / LOOKS.length;
  const all = filter.weights;
  /** Each look with room around it: what is out of sight counts as silence. */
  const width = LOOKED + UNDER + reach;
  const levels = new Float32Array(LOOKS.length * width).fill(-1);
  const heard = new Float32Array(mix.inputs);
  const answer = new Float32Array(others.outputs);
  return {
    size: mix.outputs + others.outputs,
    /** One row for each note. `level` is how loud it is next to the usual. */
    listen(looks: Float32Array, loudest: number, level: number): Float32Array {
      const size = mix.outputs + others.outputs;
      const rows = new Float32Array(HEARD * size);
      for (let look = 0; look < LOOKS.length; look++) {
        for (let i = 0; i < LOOKED; i++) {
          const strength = (looks[look * LOOKED + i] as number) / (loudest + 1e-9);
          levels[look * width + UNDER + i] = Math.log10(strength + 1e-3) / 1.5 + 1;
        }
      }
      const most = new Float32Array(others.outputs).fill(Number.NEGATIVE_INFINITY);
      for (let note = 0; note < HEARD; note++) {
        const lowest = note + LOWEST_LINE - LOWEST_LOOK;
        for (let row = 0; row < filter.outputs; row++) {
          let sum = filter.biases[row] as number;
          for (let look = 0; look < LOOKS.length; look++) {
            const weights = row * filter.inputs + look * reach;
            const from = look * width + lowest;
            for (let k = 0; k < reach; k++) {
              sum += (all[weights + k] as number) * (levels[from + k] as number);
            }
          }
          heard[row] = leaky(sum);
        }
        const pitch = note / 24 - 1;
        heard[filter.outputs] = pitch;
        heard[filter.outputs + 1] = level;
        heard[filter.outputs + 2] = level * pitch;
        const mine = rows.subarray(note * size, note * size + mix.outputs);
        pass(mix, heard, mine);
        for (let i = 0; i < mine.length; i++) mine[i] = leaky(mine[i] as number);
        pass(others, mine, answer);
        for (let i = 0; i < most.length; i++) {
          most[i] = Math.max(most[i] as number, answer[i] as number);
        }
      }
      for (let note = 0; note < HEARD; note++) rows.set(most, note * size + mix.outputs);
      return rows;
    },
  };
}

function createLine(model: LineModel) {
  const ear = createEar(model);
  const [forward, back] = [createMemory(model, ""), createMemory(model, "_reverse")];
  const end = readLayer(model, "o");
  return {
    ear,
    /** Odds of each note at each rise. */
    answer(heard: readonly Float32Array[], waits: readonly number[]): Float32Array[] {
      const odds = heard.map(() => new Float32Array(HEARD));
      const inputs = new Float32Array(ear.size + 2);
      const own = ear.size - (end.inputs - forward.size - back.size);
      const last = new Float32Array(end.inputs);
      const result = new Float32Array(1);
      for (let note = 0; note < HEARD; note++) {
        const row = (rise: number) =>
          (heard[rise] as Float32Array).subarray(note * ear.size, (note + 1) * ear.size);
        const read = (rise: number) => {
          inputs.set(row(rise));
          inputs[ear.size] = Math.log10((waits[rise] ?? 1) + 0.02);
          inputs[ear.size + 1] = Math.log10((waits[rise + 1] ?? 1) + 0.02);
          return inputs;
        };
        const memories = heard.map(() => new Float32Array(forward.size + back.size));
        const memory = new Float32Array(forward.size);
        for (let rise = 0; rise < heard.length; rise++) {
          forward.step(read(rise), memory);
          memories[rise]?.set(memory);
        }
        memory.fill(0);
        for (let rise = heard.length - 1; rise >= 0; rise--) {
          back.step(read(rise), memory);
          memories[rise]?.set(memory, forward.size);
        }
        for (const [rise, both] of memories.entries()) {
          last.set(row(rise).subarray(0, ear.size - own));
          last.set(both, ear.size - own);
          pass(end, last, result);
          (odds[rise] as Float32Array)[note] = result[0] as number;
        }
      }
      return odds;
    },
  };
}

/**
 * Looks for the notes of a recorded bass, also those plucked while others ring. It hears all of
 * it before answering: what comes before and after a note tells what it is.
 */
export async function hearLine(
  /** Each one is wrong about other notes: what counts is what they say together. */
  models: readonly LineModel[],
  { samples, sampleRate }: { readonly samples: Float32Array; readonly sampleRate: number },
  { lowest, highest, a4Hz }: { lowest: number; highest: number; a4Hz: number },
  /** Lets the screen breathe. */
  rest: () => Promise<void> = async () => {},
): Promise<MaybeNote[]> {
  const sound = toTakeRate(samples, sampleRate);
  await rest();
  const rises = findRises(sound);
  if (rises.length === 0) return [];
  const look = createLooks(a4Hz);
  const looks: Float32Array[] = [];
  for (const [i, at] of rises.entries()) {
    if (i % AT_ONCE === 0) await rest();
    looks.push(look(sound, at));
  }
  const loudest = looks.map((each) =>
    each.subarray(SOUNDS * LOOKED, SOUNDED * LOOKED).reduce((a, b) => Math.max(a, b), 0),
  );
  const usual = usualOf(loudest) + 1e-9;
  const waits = rises.map((at, i) => Math.min(1, at - (rises[i - 1] ?? Number.NEGATIVE_INFINITY)));
  const sums = rises.map(() => new Float32Array(HEARD));
  for (const model of models) {
    const line = createLine(model);
    const heard: Float32Array[] = [];
    for (const [i, each] of looks.entries()) {
      if (i % AT_ONCE === 0) await rest();
      const loud = loudest[i] ?? 0;
      heard.push(line.ear.listen(each, loud, Math.log10(loud / usual + 1e-3)));
    }
    for (const [i, odds] of line.answer(heard, waits).entries()) {
      odds.forEach((x, note) => {
        (sums[i] as Float32Array)[note] = (sums[i]?.[note] ?? 0) + x / models.length;
      });
    }
    await rest();
  }
  return rises.map((at, i) => ({
    at,
    sure: new Map(
      [...(sums[i] ?? [])].flatMap((odds, note) => {
        const midi = LOWEST_LINE + note;
        return midi < lowest || midi > highest ? [] : [[midi, sigmoid(odds)] as const];
      }),
    ),
  }));
}
