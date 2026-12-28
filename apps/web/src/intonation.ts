import { createIntonation, hzToMidi } from "@bassup/core";
import { tuning } from "./settings.ts";

/** How far from its tuning the instrument is now (ADR 0046). */
const intonation = createIntonation();

const pitchOf = (hz: number) => hzToMidi(hz, tuning().a4Hz);

export const forgetIntonation = intonation.reset;
export const followIntonation = (hz: number) => intonation.hear(pitchOf(hz));
/** It was this note, however it sounds. */
export const knowNote = (hz: number, midi: number) => intonation.know(pitchOf(hz), midi);
/** The note that was played. Between two of them, the one that was asked. */
export const noteOf = (hz: number, isAsked?: (midi: number) => boolean) =>
  intonation.read(pitchOf(hz), isAsked);
/** Where the A of the instrument is, to read a sound with many notes. */
export const heardA4 = () => tuning().a4Hz * 2 ** (intonation.offset() / 12);

/** The same for a recording, that may be of another day. */
export function a4Of(sounds: readonly { readonly hz: number | null }[]): number {
  const own = createIntonation();
  for (const { hz } of sounds) if (hz !== null) own.hear(pitchOf(hz));
  return tuning().a4Hz * 2 ** (own.offset() / 12);
}
