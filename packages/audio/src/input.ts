import { BLOCK } from "./curve.ts";
import { listeners } from "./listeners.ts";

export interface HeardNote {
  /** Moment of the pluck, in seconds of the input clock. */
  readonly attack: number;
  readonly confirmed: number;
  readonly hz: number;
  /** How sure the detector is, from 0 to 1. See `CERTAIN`. */
  readonly clarity: number;
  /** Loudest sample around the note, from 0 to 1. */
  readonly level: number;
}

/** A note under this clarity may be another one. The same as in crates/dsp. */
export const CERTAIN = 0.9;

/** What sounds right now, for the tuner. */
export interface Reading {
  /** 0 when nothing has a pitch. */
  readonly hz: number;
  readonly clarity: number;
  readonly level: number;
}

export interface InputOptions {
  readonly wasmUrl: string;
  readonly processorUrl: string;
  /** Range of the configured instrument. */
  readonly minHz: number;
  readonly maxHz: number;
  /** Empty for the system default. */
  readonly deviceId: string;
  /** Keeps up to this many seconds of sound in memory. 0 records nothing. */
  readonly recordSeconds: number;
  /** Keeps the latest sound instead of the first. `sound` reads it. */
  readonly loops?: boolean;
}

export interface InputReport {
  readonly engine: "browser" | "wasapi";
  readonly sampleRate: number;
  readonly channels: number | undefined;
  /** Should be all false: they are made for voice and damage the bass. */
  readonly processing: readonly (boolean | undefined)[];
  /** From the microphone to the detector, p95. The browser does not tell. */
  readonly inputLatencyMs: number | null;
  readonly outputLatencyMs: number | null;
  /** Times that the browser skipped sound. */
  readonly gaps: number;
  /** How far the audio clock fell behind the system clock. */
  readonly lostMs: number | null;
}

/** The audio clock may fall this far behind for a moment, in milliseconds. */
const LATE = 60;

/** Whether sound was lost between two reports. What was played then is unknown. */
export function soundWasLost(
  before: Pick<InputReport, "gaps" | "lostMs">,
  after: Pick<InputReport, "gaps" | "lostMs">,
): boolean {
  return after.gaps > before.gaps || (after.lostMs ?? 0) - (before.lostMs ?? 0) > LATE;
}

export interface AudioInput {
  readonly deviceId: string;
  /** Tells microphones apart, also behind the system default. The same every day. */
  readonly hardware: string;
  /** What the browser hears. Null when the sound does not go through it. */
  readonly stream: MediaStream | null;
  /** Seconds of the input clock, comparable with `HeardNote.attack`. */
  now(): number;
  /** Quieter sounds are ignored from now on. */
  setGate(gate: number): void;
  /** While it is off, the recording skips the sound. The clock goes on. */
  record(on: boolean): void;
  onNote(listener: (note: HeardNote) => void): () => void;
  /** The latest note came under `CERTAIN`, and now it is known which one it was. */
  onCertain(listener: (hz: number) => void): () => void;
  /** Moment of every pluck, also of many strings at once. It is known before the note. */
  onAttack(listener: (attack: number) => void): () => void;
  onLevel(listener: (level: number) => void): () => void;
  /** As often as the level. */
  onReading(listener: (reading: Reading) => void): () => void;
  /** The device was unplugged or its permission was taken away. */
  onLost(listener: () => void): () => void;
  report(): InputReport;
  recording(): Promise<{ samples: Float32Array; sampleRate: number } | null>;
  /** What sounded between two moments. Null when it is not kept. */
  sound(from: number, to: number): Promise<{ samples: Float32Array; sampleRate: number } | null>;
  close(): Promise<void>;
}

/** Between two looks at the sound that has not arrived, in milliseconds. */
const ARRIVES = 25;
const LONGEST_WAIT = 1500;

/** On a slow computer the clock runs ahead of the sound: what is missing is on its way. */
export async function untilArrives<T>(read: () => T | null | Promise<T | null>): Promise<T | null> {
  for (let waited = 0; ; waited += ARRIVES) {
    const found = await read();
    if (found || waited >= LONGEST_WAIT) return found;
    await new Promise((done) => setTimeout(done, ARRIVES));
  }
}

/** Reads from a loop where each sample is at its place since the start. */
export function readLoop(
  loop: Float32Array,
  end: number,
  from: number,
  to: number,
): Float32Array | null {
  const [first, last] = [Math.round(from), Math.round(to)];
  if (first < Math.max(0, end - loop.length + BLOCK) || last > end || last <= first) return null;
  return Float32Array.from(
    { length: last - first },
    (_, i) => loop[(first + i) % loop.length] ?? 0,
  );
}

// Same as `Settings::default` in crates/dsp, tuned with a real bass (ADR 0009).
const MIN_CLARITY = 0.95;
const STABLE = 2;

/** Opens the microphone or interface. Call it from a click: browsers need it. */
export async function openInput(options: InputOptions): Promise<AudioInput> {
  const context = new AudioContext({ latencyHint: "interactive" });
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        ...(options.deviceId && { deviceId: { ideal: options.deviceId } }),
      },
    });
    const [module] = await Promise.all([
      WebAssembly.compileStreaming(fetch(options.wasmUrl)),
      context.audioWorklet.addModule(options.processorUrl),
    ]);
    return await connect(context, stream, module, options);
  } catch (error) {
    for (const track of stream?.getTracks() ?? []) track.stop();
    await context.close();
    throw error;
  }
}

async function connect(
  context: AudioContext,
  stream: MediaStream,
  module: WebAssembly.Module,
  { minHz, maxHz, recordSeconds, loops = false }: InputOptions,
): Promise<AudioInput> {
  const notes = listeners<HeardNote>();
  const certain = listeners<number>();
  const attacks = listeners<number>();
  const levels = listeners<number>();
  const readings = listeners<Reading>();
  const lost = listeners<void>();
  // Reserved up front: the audio thread only writes into it.
  const recording =
    recordSeconds > 0 && typeof SharedArrayBuffer !== "undefined"
      ? {
          samples: new SharedArrayBuffer(
            4 * BLOCK * Math.ceil((recordSeconds * context.sampleRate) / BLOCK),
          ),
          length: new SharedArrayBuffer(4),
          loops,
        }
      : null;
  const node = new AudioWorkletNode(context, "bassup", {
    channelCount: 1,
    channelCountMode: "explicit",
    processorOptions: { module, minHz, maxHz, recording },
  });
  let gaps = 0;
  node.port.onmessage = ({ data }) => {
    if (data.type === "note") notes.send(data);
    else if (data.type === "certain") certain.send(data.hz);
    else if (data.type === "attack") attacks.send(data.attack);
    else {
      gaps = data.gaps;
      levels.send(data.level);
      readings.send(data);
    }
  };
  node.onprocessorerror = () => lost.send();
  context.createMediaStreamSource(stream).connect(node);
  node.connect(context.destination); // silent, but keeps it running
  await context.resume();
  /** A phone may stop the sound of an app that is not in sight. */
  const wake = () => {
    if (!document.hidden && context.state !== "running") context.resume().catch(console.warn);
  };
  document.addEventListener("visibilitychange", wake);

  const track = stream.getAudioTracks()[0];
  const settings = track?.getSettings() ?? {};
  track?.addEventListener("ended", () => lost.send());
  const start = { wall: performance.now(), audio: context.currentTime };

  return {
    deviceId: settings.deviceId ?? "",
    hardware: `${settings.deviceId}/${track?.label}`,
    stream,
    now: () => context.currentTime,
    setGate: (gate) => node.port.postMessage({ gate, minClarity: MIN_CLARITY, stable: STABLE }),
    record: (on) => node.port.postMessage({ record: on }),
    onNote: notes.add,
    onCertain: certain.add,
    onAttack: attacks.add,
    onLevel: levels.add,
    onReading: readings.add,
    onLost: lost.add,
    report: () => ({
      engine: "browser",
      sampleRate: context.sampleRate,
      channels: settings.channelCount,
      processing: [
        settings.echoCancellation as boolean | undefined,
        settings.noiseSuppression,
        settings.autoGainControl,
      ],
      inputLatencyMs: null,
      outputLatencyMs: Math.round(1000 * (context.baseLatency + (context.outputLatency ?? 0))),
      gaps,
      lostMs: Math.round(
        performance.now() - start.wall - 1000 * (context.currentTime - start.audio),
      ),
    }),
    async recording() {
      if (!recording || loops) return null;
      const length = Atomics.load(new Int32Array(recording.length), 0);
      const samples = new Float32Array(recording.samples, 0, length).slice();
      return { samples, sampleRate: context.sampleRate };
    },
    async sound(from, to) {
      if (!recording || !loops) return null;
      const { sampleRate } = context;
      const [length, loop] = [
        new Int32Array(recording.length),
        new Float32Array(recording.samples),
      ];
      const samples = await untilArrives(() =>
        readLoop(loop, Atomics.load(length, 0), from * sampleRate, to * sampleRate),
      );
      return samples && { samples, sampleRate };
    },
    async close() {
      document.removeEventListener("visibilitychange", wake);
      for (const each of stream.getTracks()) each.stop();
      if (context.state !== "closed") await context.close();
    },
  };
}
