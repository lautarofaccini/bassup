import { encodeWav, findPlucks, loudestAfter } from "@bassup/audio";
import {
  addHits,
  checkNotes,
  chooseNotes,
  findTechniques,
  hearingOf,
  hearLine,
  hearRiff,
  hzToMidi,
  placeNotes,
  positionsOf,
  quantize,
  readTake,
  SLOTS_PER_BAR,
  SLOTS_PER_BEAT,
  TAKE_RATE,
  type TabNote,
  type TakenPluck,
  toTab,
  toTakeRate,
  withoutNoise,
} from "@bassup/core";
import { type HandsFrame, seeNote } from "@bassup/vision/move";
import type { Film } from "./film.ts";
import { a4Of } from "./intonation.ts";
import { instrument, tuning } from "./settings.ts";
import { addSight, followPitch, loadDsp } from "./techniques.ts";

/** An improvisation that is not saved yet. */
export interface Take {
  /** What the camera filmed. */
  readonly film: Film | null;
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
  readonly hasCamera: boolean;
  /** What the camera saw, in seconds from the start of the samples. */
  readonly frames: readonly HandsFrame[];
}

export const barSeconds = (bpm: number) => (4 * 60) / bpm;

/** What the camera could tell of a take. */
export interface SeenTake {
  /** Notes with the hand in sight. */
  readonly seen: number;
  readonly all: number;
}

export interface WrittenTab {
  readonly notes: TabNote[];
  /** How late the sound is, in seconds. */
  readonly delay: number;
  /** Null when the camera was off. */
  readonly sight: SeenTake | null;
}

const rest = () => new Promise<void>((resolve) => setTimeout(resolve));

/** The live detector, for what has to answer at once and for the guitar. */
async function detectPlucks({ samples, sampleRate, gate }: Take) {
  const hearing = hearingOf(instrument(), tuning());
  const heard = await findPlucks(await loadDsp(), { samples, sampleRate }, hearing, gate);
  const a4Hz = a4Of(heard);
  const plucks = heard.map(({ at, hz, level }) => ({
    at,
    level,
    midi: hz === null ? null : hzToMidi(hz, a4Hz),
  }));
  return { plucks, a4Hz };
}

/** The notes of a bass, heard with all the time that it takes and with what the camera saw. */
async function hearBass(
  take: Take,
  plucks: readonly TakenPluck[],
  a4Hz: number,
): Promise<TakenPluck[]> {
  const { BASS_FOLLOW, BASS_HEARING } = await import("@bassup/content/bass-hearing");
  const { strings } = tuning();
  const midis = strings.map(({ midi }) => midi);
  const sound = toTakeRate(take.samples, take.sampleRate);
  await rest();
  const alone = await hearLine(
    BASS_HEARING,
    { samples: sound, sampleRate: TAKE_RATE },
    {
      lowest: Math.min(...midis),
      highest: Math.max(...midis) + instrument().frets,
      a4Hz,
    },
    rest,
  );
  const levelAt = (at: number) => loudestAfter(take, at);
  const maybe = withoutNoise(
    await checkNotes(BASS_FOLLOW, sound, alone, plucks, a4Hz, rest),
    plucks,
    levelAt,
  );
  const isPressed = (at: number, midi: number) =>
    seeNote(take.frames, at, positionsOf(instrument(), tuning(), midi)).place !== null;
  const slot = 60 / take.bpm / SLOTS_PER_BEAT;
  // Times count from the first beat, as those of the delay.
  const notes = hearRiff(maybe, chooseNotes(maybe, isPressed), slot, take.lead + take.delay);
  return notes.map(({ at, midi }) => ({
    at,
    midi,
    level: levelAt(at),
  }));
}

/** Writes what was played. */
export async function writeTab(take: Take): Promise<WrittenTab> {
  const { samples, sampleRate, bpm, lead, gate, suppressed, frames } = take;
  const { plucks, a4Hz } = await detectPlucks(take);
  const isBass = instrument().kind === "bass";
  const heard = isBass ? addHits(await hearBass(take, plucks, a4Hz), plucks) : plucks;
  const curve = await followPitch({ samples, sampleRate }, a4Hz);
  const techniques = addSight(
    findTechniques(curve, { gate, suppressed }),
    heard.flatMap(({ at, midi }) => (midi === null ? [] : [{ at, pitch: midi }])),
    frames,
  );
  const played = readTake(heard, curve, techniques, gate, isBass);
  const placed = placeNotes(played, instrument(), tuning(), ({ at, midi }) =>
    midi === null ? null : seeNote(frames, at, positionsOf(instrument(), tuning(), midi)),
  );
  const { slots, delay } = quantize(
    placed.map(({ at }) => at - lead),
    60 / bpm / SLOTS_PER_BEAT,
    take.delay,
  );
  const seen = placed.filter(({ at }) => seeNote(frames, at, []).hand !== null).length;
  const sight = take.hasCamera ? { seen, all: placed.length } : null;
  return { notes: toTab(placed, slots, bpm), delay, sight };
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
