import type { Step } from "./exercise.ts";
import type { LastStep } from "./skill.ts";

/** Notes in a row that are new. More than this is a memory test, not a lesson. */
const AT_ONCE = 4;

const samePlace = (a: Step | undefined, b: Step | undefined) =>
  a?.pitchClass === b?.pitchClass && a?.at[0]?.string === b?.at[0]?.string && a?.midi === b?.midi;

/** Cuts it in parts that are as even as possible, without cutting a pair in two. */
function inParts(notes: readonly Step[]): Step[][] {
  const isInPairs =
    notes.length > 2 && notes.every((note, i) => i % 2 || samePlace(note, notes[0]));
  const unit = isInPairs ? 2 : 1;
  const units = Math.ceil(notes.length / unit);
  const count = Math.ceil(notes.length / AT_ONCE);
  const cut = (i: number) => unit * Math.round((i * units) / count);
  return Array.from({ length: count }, (_, i) => notes.slice(cut(i), cut(i + 1)));
}

const asSeries = (notes: readonly Step[], how: Partial<Step>): Step[] =>
  notes.map((note, i) => ({ ...note, ...how, first: i === 0, last: i === notes.length - 1 }));

const SHOWN = { guided: true };
/** Right after seeing it: it is not known yet. */
const REHEARSED = { guided: false, rehearsal: true };
const ASKED = { guided: false };

/** Each part is shown and played, then asked, and then asked with the one before. */
function teachSeries(notes: readonly Step[]): Step[] {
  const isRoundTrip =
    notes.length > 2 && notes.every((note, i) => samePlace(note, notes[notes.length - 1 - i]));
  // The way back has nothing new.
  const parts = inParts(isRoundTrip ? notes.slice(0, Math.ceil(notes.length / 2)) : notes);
  const isWhole = parts.length === 1 && !isRoundTrip;
  const steps = parts.flatMap((part, i) => {
    const before = parts[i - 1];
    const both = before && (parts.length > 2 || isRoundTrip) ? [...before, ...part] : [];
    return [
      ...asSeries(part, SHOWN),
      ...(isWhole ? [] : asSeries(part, REHEARSED)),
      ...asSeries(both, ASKED),
    ];
  });
  return [...steps, ...asSeries(notes, ASKED)];
}

/** Questions of one note: each one is shown, asked, and asked again after the next one. */
function teachNotes(notes: readonly Step[]): Step[] {
  // The same pitch on two strings goes together.
  const questions: Step[][] = [];
  for (const note of notes) {
    const last = questions.at(-1);
    if (last && note.midi !== null && last[0]?.midi === note.midi) last.push(note);
    else questions.push([note]);
  }
  const ask = (question: readonly Step[], how: Partial<Step>) =>
    question.map((note) => ({ ...note, ...how }));
  return [
    ...questions.flatMap((question, i) => [
      ...ask(question, SHOWN),
      ...ask(question, REHEARSED),
      ...ask(questions[i - 1] ?? [], ASKED),
    ]),
    // All of them but the one that was just asked.
    ...questions.flatMap((question, i) => (i === questions.length - 2 ? [] : ask(question, ASKED))),
  ];
}

/** Whether these steps show a shape that was already learned from another root. */
const shapeOf = ({ pattern, prompt }: Step) => (prompt === "theory" ? null : pattern);

/**
 * The steps of an exercise for who is learning it. Instead of showing everything and then
 * asking for everything, it goes little by little: nothing is asked before it was played.
 */
export function littleByLittle(steps: readonly Step[]): Step[] {
  const out: Step[] = [];
  const known = new Set<string>();
  for (let from = 0; from < steps.length; ) {
    const asked = steps.findIndex(({ guided }, i) => i >= from && !guided);
    const next = steps.findIndex(({ guided }, i) => i > asked && guided);
    const end = next === -1 ? steps.length : next;
    const block = steps.slice(from, end);
    const shown = steps.slice(from, asked === -1 ? steps.length : asked);
    from = end;
    const isLesson =
      2 * shown.length === block.length &&
      shown.every((note, i) => samePlace(note, block[shown.length + i]));
    const shapes = shown.flatMap((note) => shapeOf(note) ?? []);
    if (!isLesson || (shapes.length > 0 && shapes.every((shape) => known.has(shape)))) {
      out.push(...block);
      continue;
    }
    for (const shape of shapes) known.add(shape);
    const isPlain = shown.every(({ first, last }) => first && last);
    out.push(...(isPlain ? teachNotes(shown) : teachSeries(shown)));
  }
  return out;
}

/**
 * What to play again after missing a step: the part where it was shown, with help and from
 * memory. Null when it was never shown.
 */
export function lessonAgain(steps: readonly Step[], missed: number): Step[] | null {
  const step = steps[missed];
  const shown = steps.findLastIndex(
    (before, i) =>
      i < missed &&
      before.guided &&
      before.pattern === step?.pattern &&
      before.root === step.root &&
      samePlace(before, step),
  );
  if (shown < 0) return null;
  const from = steps.findLastIndex(({ first }, i) => i <= shown && first);
  const last = steps.findIndex((each, i) => i >= shown && each.last);
  return steps.slice(from, last + 1 + (last + 1 - from));
}

/** The place where the lesson was left, among the steps of who already knows the exercise. */
export function afterLearning(steps: readonly Step[], last: LastStep): LastStep | null {
  const left = littleByLittle(steps)[last.index];
  if (!left || left.string !== last.string || left.pitchClass !== last.pitchClass) return null;
  const index = steps.findLastIndex(
    (step) =>
      !step.guided &&
      step.pattern === left.pattern &&
      step.root === left.root &&
      step.last === left.last &&
      samePlace(step, left),
  );
  return index < 0 ? null : { ...last, index };
}

/** What there is to learn in a step. A shape is the same from any root. */
const lessonOf = (step: Step): string =>
  shapeOf(step) === null
    ? [step.pattern, step.root, step.pitchClass, step.at[0]?.string, step.at[0]?.fret].join()
    : [step.pattern, step.semitones].join();

/** Whether what a step shows was never seen before it. */
export const isFirstTime = (steps: readonly Step[], index: number): boolean =>
  !steps
    .slice(0, index)
    .some((before) => before.guided && lessonOf(before) === lessonOf(steps[index] as Step));
