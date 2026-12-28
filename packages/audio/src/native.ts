import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import type { AudioInput, HeardNote, InputOptions, Reading } from "./input.ts";
import { untilArrives } from "./input.ts";
import { listeners } from "./listeners.ts";

/** Inside the desktop app, which reads the device without the browser. */
export const isDesktop = isTauri;

interface Info {
  readonly deviceId: string;
  readonly sampleRate: number;
  readonly channels: number;
  readonly raw: boolean;
}

type Event =
  | ({ type: "note" } & HeardNote)
  | { type: "certain"; hz: number }
  | { type: "attack"; attack: number }
  | ({ type: "level"; time: number; gaps: number; latencyMs: number } & Reading)
  | { type: "lost" };

export const nativeDevices = () => invoke<{ id: string; name: string }[]>("audio_devices");

/** How fast the clocks may drift apart, in seconds for each report. */
const DRIFT = 0.0005;

export async function openNativeInput(options: InputOptions): Promise<AudioInput> {
  const notes = listeners<HeardNote>();
  const certain = listeners<number>();
  const attacks = listeners<number>();
  const levels = listeners<number>();
  const readings = listeners<Reading>();
  const lost = listeners<void>();
  const clock = () => performance.now() / 1000;
  let latest = { gaps: 0, latencyMs: 0 };
  // The report that arrived soonest tells the time of the input best.
  let ahead = Number.POSITIVE_INFINITY;
  const events = new Channel<Event>((event) => {
    if (event.type === "note") notes.send(event);
    else if (event.type === "certain") certain.send(event.hz);
    else if (event.type === "attack") attacks.send(event.attack);
    else if (event.type === "lost") lost.send();
    else {
      latest = event;
      ahead = Math.min(ahead + DRIFT, clock() - event.time);
      levels.send(event.level);
      readings.send(event);
    }
  });
  const { minHz, maxHz, isBass, deviceId, recordSeconds, loops = false } = options;
  let info: Info;
  try {
    info = await invoke<Info>("audio_open", {
      options: { minHz, maxHz, isBass, deviceId, recordSeconds, loops },
      events,
    });
  } catch (name) {
    throw Object.assign(new Error(`The input could not be opened: ${name}`), { name });
  }
  return {
    deviceId: info.deviceId,
    hardware: info.deviceId,
    stream: null,
    now: () => (ahead === Number.POSITIVE_INFINITY ? 0 : clock() - ahead),
    setGate: (gate) => void invoke("audio_gate", { gate }),
    record: (on) => void invoke("audio_record", { on }),
    onNote: notes.add,
    onCertain: certain.add,
    onAttack: attacks.add,
    onLevel: levels.add,
    onReading: readings.add,
    onLost: lost.add,
    report: () => ({
      engine: "wasapi",
      sampleRate: info.sampleRate,
      channels: info.channels,
      processing: [!info.raw],
      inputLatencyMs: latest.latencyMs,
      outputLatencyMs: null,
      gaps: latest.gaps,
      lostMs: null,
    }),
    async recording() {
      if (recordSeconds === 0 || loops) return null;
      const samples = new Float32Array(await invoke<ArrayBuffer>("audio_recording"));
      return { samples, sampleRate: info.sampleRate };
    },
    async sound(from, to) {
      if (!loops) return null;
      return untilArrives(async () => {
        const samples = new Float32Array(await invoke<ArrayBuffer>("audio_sound", { from, to }));
        return samples.length > 0 ? { samples, sampleRate: info.sampleRate } : null;
      });
    },
    close: () => invoke("audio_close"),
  };
}
