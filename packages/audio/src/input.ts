import { listeners } from "./listeners.ts";

export interface HeardNote {
  /** Moment of the pluck, in seconds of the input clock. */
  readonly attack: number;
  readonly confirmed: number;
  readonly hz: number;
  readonly clarity: number;
  /** Loudest sample around the note, from 0 to 1. */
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

export interface AudioInput {
  readonly deviceId: string;
  /** Seconds of the input clock, comparable with `HeardNote.attack`. */
  now(): number;
  /** Quieter sounds are ignored from now on. */
  setGate(gate: number): void;
  onNote(listener: (note: HeardNote) => void): () => void;
  onLevel(listener: (level: number) => void): () => void;
  /** The device was unplugged or its permission was taken away. */
  onLost(listener: () => void): () => void;
  report(): InputReport;
  recording(): Promise<{ samples: Float32Array; sampleRate: number } | null>;
  close(): Promise<void>;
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
  { minHz, maxHz, recordSeconds }: InputOptions,
): Promise<AudioInput> {
  const notes = listeners<HeardNote>();
  const levels = listeners<number>();
  const lost = listeners<void>();
  // Reserved up front: the audio thread only writes into it.
  const recording =
    recordSeconds > 0 && typeof SharedArrayBuffer !== "undefined"
      ? {
          samples: new SharedArrayBuffer(4 * Math.ceil(recordSeconds * context.sampleRate)),
          length: new SharedArrayBuffer(4),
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
    else {
      gaps = data.gaps;
      levels.send(data.level);
    }
  };
  node.onprocessorerror = () => lost.send();
  context.createMediaStreamSource(stream).connect(node);
  node.connect(context.destination); // silent, but keeps it running
  await context.resume();

  const track = stream.getAudioTracks()[0];
  const settings = track?.getSettings() ?? {};
  track?.addEventListener("ended", () => lost.send());
  const start = { wall: performance.now(), audio: context.currentTime };

  return {
    deviceId: settings.deviceId ?? "",
    now: () => context.currentTime,
    setGate: (gate) => node.port.postMessage({ gate, minClarity: MIN_CLARITY, stable: STABLE }),
    onNote: notes.add,
    onLevel: levels.add,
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
      if (!recording) return null;
      const length = Atomics.load(new Int32Array(recording.length), 0);
      const samples = new Float32Array(recording.samples, 0, length).slice();
      return { samples, sampleRate: context.sampleRate };
    },
    async close() {
      for (const each of stream.getTracks()) each.stop();
      if (context.state !== "closed") await context.close();
    },
  };
}
