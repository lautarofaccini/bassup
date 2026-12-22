import type { Instrument, Tuning } from "./instrument.ts";
import { fretsFor, type NeckOptions, type NeckQuestion } from "./neck-map.ts";
import { isNatural, type PitchClass } from "./notation.ts";

export interface RouteStep extends NeckQuestion {
  /** The neck is shown while it is asked. */
  readonly guided: boolean;
}

/** Circle of fourths from C: the way the open strings of a bass move. */
const FOURTHS: readonly PitchClass[] = Array.from({ length: 12 }, (_, i) => (5 * i) % 12);

/**
 * One note at a time across the whole neck: up and down looking at it, up and
 * down from memory, and then mixed with the note before.
 */
export function neckRoute(
  instrument: Instrument,
  tuning: Tuning,
  { maxFret, accidentals }: NeckOptions,
): RouteStep[] {
  const upwards = (...notes: PitchClass[]) =>
    tuning.strings
      .flatMap((_, string) => notes.map((pitchClass) => ({ string, pitchClass })))
      .filter((question) => fretsFor(instrument, tuning, question, maxFret).length > 0);
  const notes = FOURTHS.filter(
    (note) => (accidentals || isNatural(note)) && upwards(note).length > 0,
  );
  const steps = notes.flatMap((note, i) => {
    const up = upwards(note);
    const lap = [...up, ...up.toReversed()];
    const before = notes[i - 1];
    const mixed = before === undefined ? [] : upwards(note, before);
    return [
      ...lap.map((question) => ({ ...question, guided: true })),
      ...[...lap, ...mixed].map((question) => ({ ...question, guided: false })),
    ];
  });
  // Turning around would ask for the same position twice in a row.
  return steps.filter((step, i) => {
    const previous = steps[i - 1];
    return previous?.string !== step.string || previous.pitchClass !== step.pitchClass;
  });
}
