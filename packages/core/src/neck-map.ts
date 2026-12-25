import type { Instrument, Tuning } from "./instrument.ts";
import { isNatural, type PitchClass, pitchClassOf } from "./notation.ts";

/** "On this string, play this note." */
export interface NeckQuestion {
  /** 0 is the lowest string. */
  readonly string: number;
  readonly pitchClass: PitchClass;
}

export type Answer = "right" | "wrong_octave" | "wrong_note";

export interface NeckOptions {
  /** Only asks for notes found up to this fret. */
  readonly maxFret: number;
  readonly accidentals: boolean;
  /** Left out of the exercise. */
  readonly skippedStrings?: readonly number[];
  readonly skippedNotes?: readonly PitchClass[];
}

/** Frets where the asked note is, up to `maxFret`. */
export function fretsFor(
  instrument: Instrument,
  tuning: Tuning,
  { string, pitchClass }: NeckQuestion,
  maxFret = instrument.frets,
): number[] {
  const open = tuning.strings[string];
  if (!open) return [];
  const frets = Array.from({ length: Math.min(maxFret, instrument.frets) + 1 }, (_, i) => i);
  return frets.filter((fret) => pitchClassOf(open.midi + fret) === pitchClass);
}

export function neckQuestions(
  instrument: Instrument,
  tuning: Tuning,
  { maxFret, accidentals, skippedStrings = [], skippedNotes = [] }: NeckOptions,
): NeckQuestion[] {
  return tuning.strings.flatMap((_, string) =>
    Array.from({ length: 12 }, (_, pitchClass) => ({ string, pitchClass })).filter(
      (question) =>
        !skippedStrings.includes(string) &&
        !skippedNotes.includes(question.pitchClass) &&
        (accidentals || isNatural(question.pitchClass)) &&
        fretsFor(instrument, tuning, question, maxFret).length > 0,
    ),
  );
}

/**
 * Sound alone does not tell the string, so the question sets it: the note has
 * to exist on that string, anywhere on the neck.
 */
export function judge(
  instrument: Instrument,
  tuning: Tuning,
  question: NeckQuestion,
  midi: number,
): Answer {
  if (pitchClassOf(midi) !== question.pitchClass) return "wrong_note";
  const open = tuning.strings[question.string];
  const onString = open && midi >= open.midi && midi <= open.midi + instrument.frets;
  return onString ? "right" : "wrong_octave";
}

export interface ItemProgress {
  readonly asked: number;
  /** Times it was right at the first try. */
  readonly right: number;
  /** How often it comes up compared with the others. */
  readonly weight: number;
}

const NEW_ITEM: ItemProgress = { asked: 0, right: 0, weight: 1 };
const MIN_WEIGHT = 0.25;
const MAX_WEIGHT = 8;

export function recordAnswer(progress: ItemProgress | undefined, right: boolean): ItemProgress {
  const { asked, right: before, weight: old } = progress ?? NEW_ITEM;
  const weight = old * (right ? 0.6 : 2.5);
  return {
    asked: asked + 1,
    right: before + (right ? 1 : 0),
    weight: Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, weight)),
  };
}

export const questionKey = ({ string, pitchClass }: NeckQuestion) => `${string}:${pitchClass}`;

/**
 * Picks at random. What was failed comes up more, never twice in a row. Neither does the
 * same note on another string, if there are others: they sound alike.
 */
export function nextQuestion(
  questions: readonly NeckQuestion[],
  progress: ReadonlyMap<string, ItemProgress>,
  previous: NeckQuestion | null,
  random: () => number = Math.random,
): NeckQuestion {
  const last = previous && questions.length > 1 ? questionKey(previous) : null;
  const others = questions.filter((question) => questionKey(question) !== last);
  const apart = others.filter(({ pitchClass }) => pitchClass !== previous?.pitchClass);
  const options = apart.length > 0 ? apart : others;
  const weightOf = (q: NeckQuestion) => (progress.get(questionKey(q)) ?? NEW_ITEM).weight;
  let left = random() * options.reduce((sum, question) => sum + weightOf(question), 0);
  const chosen = options.find((question) => {
    left -= weightOf(question);
    return left < 0;
  });
  const question = chosen ?? options.at(-1);
  if (!question) throw new Error("There are no questions to ask");
  return question;
}
