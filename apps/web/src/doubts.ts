import type { AudioInput } from "@bassup/audio";
import type { LineModel } from "@bassup/core";
import { doubtfulParts, hearLine, inPieces, type LiveNote, settleNotes } from "@bassup/core";
import { tuning } from "./settings.ts";
import { notesOfNeck } from "./strumming.ts";

/** Of a pass, what is heard again: the rest would keep the player waiting. In seconds. */
const LONGEST = 16;
/** At once, and what is around it to know what it is. In seconds. */
const PIECE = 3;
const CONTEXT = 1;
/** On a slow phone it stops here, with what it has. In milliseconds. */
const PATIENCE = 1500;

let loaded: Promise<LineModel | undefined> | undefined;
/** Hears a note by what is around it. One network is enough to look for what was asked. */
const loadLine = () => {
  loaded ??= import("@bassup/content/bass-hearing").then(({ BASS_HEARING }) => BASS_HEARING.at(-1));
  return loaded;
};

const rest = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * What was played on a bass, once it ended: where the live detector did not hear what was asked,
 * or heard something else, the sound is heard again.
 */
export async function hearDoubts(
  input: AudioInput,
  span: readonly [number, number],
  played: readonly LiveNote[],
  doubts: readonly number[],
  isAsked: (attack: number, midi: number) => boolean,
): Promise<readonly LiveNote[]> {
  const parts = inPieces(doubtfulParts(doubts, span, LONGEST), PIECE);
  if (parts.length === 0) return played;
  const [line, sound] = await Promise.all([
    // Without a connection it may not arrive: the app goes on without it.
    loadLine().catch(() => undefined),
    input.sound(...span).catch(() => null),
  ]);
  if (!line || !sound) return played;
  const neck = notesOfNeck();
  const range = { lowest: neck[0] ?? 0, highest: neck.at(-1) ?? 0, a4Hz: tuning().a4Hz };
  const { samples, sampleRate } = sound;
  const until = performance.now() + PATIENCE;
  const heard = [];
  const done = [];
  for (const [from, to] of parts) {
    if (performance.now() > until) break;
    const start = Math.max(span[0], from - CONTEXT);
    const end = Math.min(span[1], to + CONTEXT);
    const piece = samples.subarray((start - span[0]) * sampleRate, (end - span[0]) * sampleRate);
    const notes = await hearLine([line], { samples: piece, sampleRate }, range, rest).catch(
      () => null,
    );
    if (!notes) break;
    heard.push(
      ...notes
        .map(({ at, sure }) => ({ at: start + at, sure }))
        .filter(({ at }) => at >= from && at < to),
    );
    done.push([from, to] as const);
  }
  return settleNotes(played, heard, done, isAsked);
}
