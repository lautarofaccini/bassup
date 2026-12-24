import { encodeWav, findPlucks } from "@bassup/audio";
import {
  detectionRange,
  findDelay,
  findTechniques,
  hzToMidi,
  placeNotes,
  positionsOf,
  readTake,
  SLOTS_PER_BAR,
  SLOTS_PER_BEAT,
  type TabNote,
  toTab,
} from "@bassup/core";
import { type HandsFrame, seePlace } from "@bassup/vision/move";
import { instrument, tuning } from "./settings.ts";
import { addSight, followPitch, loadDsp } from "./techniques.ts";

/** An improvisation that is not saved yet. */
export interface Take {
  readonly samples: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
  readonly bpm: number;
  /** Seconds of sound before the first beat. */
  readonly lead: number;
  readonly gate: number;
  /** The computer removes the noise. */
  readonly suppressed: boolean;
  /** What the equipment usually delays, in seconds. */
  readonly delay: number;
  /** What the camera saw, in seconds from the start of the samples. */
  readonly frames: readonly HandsFrame[];
}

export const barSeconds = (bpm: number) => (4 * 60) / bpm;

/** Writes what was played. Returns also how late the sound is. */
export async function writeTab(take: Take): Promise<{ notes: TabNote[]; delay: number }> {
  const { samples, sampleRate, bpm, lead, gate, suppressed, frames } = take;
  const range = detectionRange(instrument(), tuning());
  const heard = await findPlucks(await loadDsp(), { samples, sampleRate }, range, gate);
  const plucks = heard.map(({ at, hz, level }) => ({
    at,
    level,
    midi: hz === null ? null : hzToMidi(hz, tuning().a4Hz),
  }));
  const curve = await followPitch({ samples, sampleRate });
  const techniques = addSight(
    findTechniques(curve, { gate, suppressed }),
    plucks.flatMap(({ at, midi }) => (midi === null ? [] : [{ at, pitch: midi }])),
    frames,
  );
  const played = readTake(plucks, curve, techniques, gate);
  const placed = placeNotes(played, instrument(), tuning(), ({ at, midi }) =>
    midi === null ? null : seePlace(frames, at, positionsOf(instrument(), tuning(), midi)),
  );
  const slot = 60 / bpm / SLOTS_PER_BEAT;
  const delay = findDelay(
    placed.map(({ at }) => at - lead),
    slot,
    take.delay,
  );
  return { notes: toTab(placed, bpm, lead + delay), delay };
}

/** Bars that it takes to hold all the notes. */
export const barsFor = (notes: readonly TabNote[]) =>
  Math.max(1, ...notes.map(({ slot }) => Math.floor(slot / SLOTS_PER_BAR) + 1));

/** Enough for a bass, and a third of the size. */
const KEPT_RATE = 16_000;

/** A part of a recording, in a small file. */
export async function cutSound(
  { samples, sampleRate }: { samples: Float32Array<ArrayBuffer>; sampleRate: number },
  from: number,
  to: number,
): Promise<Blob> {
  const part = samples.slice(
    Math.max(0, Math.round(from * sampleRate)),
    Math.max(1, Math.round(to * sampleRate)),
  );
  const buffer = new AudioBuffer({ length: Math.max(1, part.length), sampleRate });
  buffer.copyToChannel(part, 0);
  const length = Math.max(1, Math.ceil((part.length / sampleRate) * KEPT_RATE));
  const context = new OfflineAudioContext(1, length, KEPT_RATE);
  const source = new AudioBufferSourceNode(context, { buffer });
  source.connect(context.destination);
  source.start();
  const small = await context.startRendering();
  return new Blob([encodeWav(small.getChannelData(0), KEPT_RATE)], { type: "audio/wav" });
}

export async function readSound(audio: Blob) {
  const context = new OfflineAudioContext(1, 1, KEPT_RATE);
  const buffer = await context.decodeAudioData(await audio.arrayBuffer());
  return { samples: buffer.getChannelData(0).slice(), sampleRate: buffer.sampleRate };
}
