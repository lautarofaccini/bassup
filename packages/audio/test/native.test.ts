import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isDesktop, openNativeInput, readLoop } from "../src/index.ts";

type Send = (event: object) => void;

const HEARING = { minHz: 38, maxHz: 320, isBass: true };
const OPTIONS = { wasmUrl: "", processorUrl: "", ...HEARING, deviceId: "" };
let calls: [string, unknown][];
let send: Send;
let fail: string | null;

/** Stands for the Rust side: `send` delivers events like its channel does. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["performance"] });
  calls = [];
  fail = null;
  const callbacks: ((message: unknown) => void)[] = [];
  const internals = {
    transformCallback: (callback: (message: unknown) => void) => callbacks.push(callback) - 1,
    unregisterCallback: () => {},
    async invoke(command: string, args: { events?: { id: number } }) {
      calls.push([command, args]);
      if (fail) throw fail;
      if (command === "audio_recording") return new Float32Array([0.5, -0.5]).buffer;
      if (command === "audio_sound") return new Float32Array([0.25]).buffer;
      if (command !== "audio_open") return null;
      let index = 0;
      send = (message) => callbacks[args.events?.id ?? -1]?.({ index: index++, message });
      return { deviceId: "mic", sampleRate: 48_000, channels: 2, raw: true };
    },
  };
  vi.stubGlobal("window", { __TAURI_INTERNALS__: internals });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const level = (time: number) => ({
  type: "level",
  time,
  level: 0.1,
  gaps: 2,
  latencyMs: 10,
  hz: 41,
  clarity: 1,
});

test("delivers notes and levels, and keeps the time of the input", async () => {
  const input = await openNativeInput({ ...OPTIONS, recordSeconds: 1 });
  const notes = vi.fn();
  const levels = vi.fn();
  input.onNote(notes);
  const stop = input.onLevel(levels);
  const readings = vi.fn();
  input.onReading(readings);
  vi.advanceTimersByTime(1000);
  send(level(0.9));
  vi.advanceTimersByTime(100);
  send(level(0.95)); // arrived late: the first one tells the time better
  expect(input.now()).toBeCloseTo(1, 2);
  const note = { attack: 0.8, confirmed: 0.9, hz: 41.2, clarity: 0.99, level: 0.3 };
  send({ type: "note", ...note });
  expect(notes).toHaveBeenCalledWith(expect.objectContaining(note));
  const certain = vi.fn();
  input.onCertain(certain);
  send({ type: "certain", hz: 41 });
  expect(certain).toHaveBeenCalledWith(41);
  stop();
  send(level(1));
  expect(levels).toHaveBeenCalledTimes(2);
  expect(readings).toHaveBeenLastCalledWith(expect.objectContaining({ hz: 41, clarity: 1 }));
  expect(input.report()).toMatchObject({ engine: "wasapi", inputLatencyMs: 10, gaps: 2 });
  expect(await input.recording()).toEqual({
    samples: new Float32Array([0.5, -0.5]),
    sampleRate: 48_000,
  });
  input.setGate(0.2);
  input.record(false);
  await input.close();
  expect(calls.map(([command]) => command)).toEqual([
    "audio_open",
    "audio_recording",
    "audio_gate",
    "audio_record",
    "audio_close",
  ]);
});

test("the latest sound is asked by its time", async () => {
  const input = await openNativeInput({ ...OPTIONS, recordSeconds: 10, loops: true });
  const attacks = vi.fn();
  input.onAttack(attacks);
  send({ type: "attack", attack: 1.5 });
  expect(attacks).toHaveBeenCalledWith(1.5);
  expect(await input.sound(1, 2)).toEqual({
    samples: new Float32Array([0.25]),
    sampleRate: 48_000,
  });
  expect(calls.at(-1)).toEqual(["audio_sound", { from: 1, to: 2 }]);
  expect(await input.recording()).toBeNull();
});

test("a loop keeps only the latest sound", () => {
  // Sample 300 is at place 44.
  const loop = Float32Array.from({ length: 256 }, (_, i) => (i < 128 ? 256 + i : i));
  expect(readLoop(loop, 384, 257, 260)).toEqual(new Float32Array([257, 258, 259]));
  expect(readLoop(loop, 384, 200, 260)).toBeNull();
  expect(readLoop(loop, 384, 380, 385)).toBeNull();
});

test("a lost device and a failed opening are told apart", async () => {
  const input = await openNativeInput({ ...OPTIONS, recordSeconds: 0 });
  const lost = vi.fn();
  input.onLost(lost);
  send({ type: "lost" });
  expect(lost).toHaveBeenCalledOnce();
  expect(await input.recording()).toBeNull();
  fail = "NotFoundError";
  const failed = openNativeInput({ ...OPTIONS, recordSeconds: 0 });
  await expect(failed).rejects.toMatchObject({ name: "NotFoundError" });
});

test("a browser is not the desktop app", () => {
  expect(isDesktop()).toBe(false);
});
