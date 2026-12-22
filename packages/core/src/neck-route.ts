import type { Instrument, Tuning } from "./instrument.ts";
import { fretsFor, type NeckOptions, type NeckQuestion, neckQuestions } from "./neck-map.ts";
import type { PitchClass } from "./notation.ts";

export interface RouteStep extends NeckQuestion {
  /** The neck is shown while it is asked. */
  readonly guided: boolean;
}

/** Circle of fourths from C: the way the open strings of a bass move. */
export const FOURTHS: readonly PitchClass[] = Array.from({ length: 12 }, (_, i) => (5 * i) % 12);

/**
 * One note at a time across the whole neck: up and down looking at it, up and
 * down from memory, and then mixed with the note before. With a single string, its
 * notes in order instead.
 */
export function neckRoute(
  instrument: Instrument,
  tuning: Tuning,
  options: NeckOptions,
): RouteStep[] {
  const questions = neckQuestions(instrument, tuning, options);
  if (questions.every(({ string }) => string === questions[0]?.string)) {
    const fret = (question: NeckQuestion) => fretsFor(instrument, tuning, question)[0] ?? 0;
    return withoutRepeats(twice(questions.toSorted((a, b) => fret(a) - fret(b))));
  }
  const upwards = (...notes: PitchClass[]) =>
    tuning.strings.flatMap((_, string) =>
      notes.flatMap((note) =>
        questions.filter((each) => each.string === string && each.pitchClass === note),
      ),
    );
  const notes = FOURTHS.filter((note) => upwards(note).length > 0);
  const steps = notes.flatMap((note, i) => {
    const before = notes[i - 1];
    const mixed = before === undefined ? [] : upwards(note, before);
    return [...twice(upwards(note)), ...mixed.map((question) => ({ ...question, guided: false }))];
  });
  return withoutRepeats(steps);
}

/** Up and down with help, and again from memory. */
function twice(up: readonly NeckQuestion[]): RouteStep[] {
  const lap = [...up, ...up.toReversed()];
  return [true, false].flatMap((guided) => lap.map((question) => ({ ...question, guided })));
}

/** Turning around would ask for the same position twice in a row. */
function withoutRepeats(steps: readonly RouteStep[]): RouteStep[] {
  const same = (a?: RouteStep, b?: RouteStep) =>
    a?.string === b?.string && a?.pitchClass === b?.pitchClass;
  if (steps.every((step) => same(step, steps[0]))) {
    return [true, false].flatMap((guided) => steps.slice(0, 1).map((s) => ({ ...s, guided })));
  }
  const kept = steps.filter((step, i) => i === 0 || !same(step, steps[i - 1]));
  // The route starts over at the end.
  return same(kept.at(-1), kept[0]) ? kept.slice(0, -1) : kept;
}
