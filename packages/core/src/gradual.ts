import type { Step } from "./exercise.ts";

/** Notes in a row that are new. More than this is a memory test, not a lesson. */
const AT_ONCE = 4;

const samePlace = (a: Step | undefined, b: Step | undefined) =>
  a?.pitchClass === b?.pitchClass && a?.at[0]?.string === b?.at[0]?.string && a?.midi === b?.midi;

/** A note with help, and the same one from memory. */
interface Note {
  readonly shown: Step;
  readonly asked: Step;
}
const shownOf = (notes: readonly Note[]) => notes.map(({ shown }) => shown);
const askedOf = (notes: readonly Note[]) => notes.map(({ asked }) => asked);

/** Cuts it in parts that are as even as possible, without cutting a pair in two. */
function inParts(notes: readonly Note[]): Note[][] {
  const isInPairs =
    notes.length > 2 && notes.every(({ shown }, i) => i % 2 || samePlace(shown, notes[0]?.shown));
  const unit = isInPairs ? 2 : 1;
  const units = Math.ceil(notes.length / unit);
  const count = Math.ceil(notes.length / AT_ONCE);
  const cut = (i: number) => unit * Math.round((i * units) / count);
  return Array.from({ length: count }, (_, i) => notes.slice(cut(i), cut(i + 1)));
}

/** In the middle of an exercise a note may be "the next one". A series starts by its name. */
const asSeries = (notes: readonly Step[], how: Partial<Step> = {}): Step[] =>
  notes.map((note, i) => ({
    ...note,
    ...how,
    prompt: i === 0 && note.prompt === "next" ? "note" : note.prompt,
    first: i === 0,
    last: i === notes.length - 1,
  }));

/** Right after seeing it: it is not known yet. */
const REHEARSED = { rehearsal: true };
/** The parts that were just learned, in a row and still in sight. */
const JOINED = { rehearsal: true, guided: true };
const PARTIAL = { partial: true };

/** Each part is shown and played, and then with the one before. From memory, only the whole. */
function teachSeries(notes: readonly Note[]): Step[] {
  const isRoundTrip =
    notes.length > 2 &&
    notes.every(({ shown }, i) => samePlace(shown, notes[notes.length - 1 - i]?.shown));
  // The way back has nothing new.
  const parts = inParts(isRoundTrip ? notes.slice(0, Math.ceil(notes.length / 2)) : notes);
  if (parts.length === 1) return [...asSeries(shownOf(notes)), ...askedOf(notes)];
  const steps = parts.flatMap((part, i) => {
    const before = parts[i - 1];
    return [
      ...asSeries(shownOf(part)),
      ...asSeries(shownOf(before ? [...before, ...part] : []), JOINED),
    ];
  });
  return [...steps, ...askedOf(notes)];
}

/**
 * Questions of one note: each one is shown, asked, and asked again after the next one. At
 * the end, all of them.
 */
function teachNotes(notes: readonly Note[]): Step[] {
  // The same pitch on two strings goes together.
  const questions: Note[][] = [];
  for (const note of notes) {
    const last = questions.at(-1);
    const { midi } = note.shown;
    if (last && midi !== null && last[0]?.shown.midi === midi) last.push(note);
    else questions.push([note]);
  }
  const ask = (question: readonly Note[], how: Partial<Step>) =>
    askedOf(question).map((step) => ({ ...step, ...how }));
  return [
    ...questions.flatMap((question, i) => [
      ...shownOf(question),
      ...ask(question, REHEARSED),
      ...ask(questions[i - 1] ?? [], PARTIAL),
    ]),
    ...askedOf(notes),
  ];
}

/** Whether these steps show a shape that was already learned from another root. */
const shapeOf = ({ pattern, prompt }: Step) => (prompt === "theory" ? null : pattern);

/**
 * The steps of an exercise for who is learning it. Instead of showing everything and then
 * asking for everything, it goes little by little: nothing is asked before it was played.
 * What is known stays as it was.
 */
export function littleByLittle(
  steps: readonly Step[],
  isKnown: (step: Step) => boolean = () => false,
): Step[] {
  const out: Step[] = [];
  const learned = new Set<string>();
  for (let from = 0; from < steps.length; ) {
    const asked = steps.findIndex(({ guided }, i) => i >= from && !guided);
    const next = steps.findIndex(({ guided }, i) => i > asked && guided);
    const end = next === -1 ? steps.length : next;
    const block = steps.slice(from, end);
    const shown = steps.slice(from, asked === -1 ? steps.length : asked);
    from = end;
    const notes = shown.flatMap((note, i) => {
      const same = block[shown.length + i];
      return same && samePlace(note, same) ? [{ shown: note, asked: same }] : [];
    });
    const isLesson = 2 * shown.length === block.length && notes.length === shown.length;
    // The same scale is another shape when it starts somewhere else.
    const isShape = shown.some((note) => shapeOf(note) !== null);
    const shape = shown.map(lessonOf).join(" ");
    const isShapeKnown = isShape && learned.has(shape);
    if (!isLesson || isShapeKnown || shown.every(isKnown)) {
      out.push(...block);
      continue;
    }
    learned.add(shape);
    const isPlain = shown.every(({ first, last }) => first && last);
    out.push(...(isPlain ? teachNotes(notes) : teachSeries(notes)));
  }
  return out;
}

/**
 * What to play again after missing a step: the part where it was shown, with help and from
 * memory. Null when it was never shown.
 */
export function lessonAgain(steps: readonly Step[], missed: number): Step[] | null {
  const step = steps[missed];
  if (step?.shape) return chordAgain(steps, missed);
  const at = steps.findLastIndex(
    (before, i) =>
      i < missed &&
      before.guided &&
      !before.rehearsal &&
      before.pattern === step?.pattern &&
      before.root === step.root &&
      samePlace(before, step),
  );
  const shown = steps[at];
  if (!shown) return null;
  if (shown.first && shown.last) {
    // What follows it may be another question. The same pitch on two strings goes together.
    const isPair = (other: Step | undefined) =>
      other?.guided === true && other.midi !== null && other.midi === shown.midi;
    const question = [steps[at - 1], shown, steps[at + 1]].filter(
      (each): each is Step => each === shown || isPair(each),
    );
    return [...question, ...question.map((each) => ({ ...each, ...REHEARSED, guided: false }))];
  }
  const from = steps.findLastIndex(({ first }, i) => i <= at && first);
  const last = steps.findIndex((each, i) => i >= at && each.last);
  const part = steps.slice(from, last + 1);
  return [...part, ...part.map((each) => ({ ...each, ...REHEARSED, guided: false }))];
}

/** The strings of a chord, one by one, and then all of them. */
function chordAgain(steps: readonly Step[], missed: number): Step[] | null {
  const strum = steps[missed];
  const isIt = ({ guided, root, chord }: Step) =>
    guided && root === strum?.root && chord === strum?.chord;
  const last = steps.findLastIndex((each, i) => i < missed && isIt(each) && each.last);
  const first = steps.findLastIndex((each, i) => i <= last && each.first);
  return strum && last >= 0 ? [...steps.slice(first, last + 1), { ...strum, ...REHEARSED }] : null;
}

/** What there is to learn in a step. A shape is the same from any root. */
const lessonOf = (step: Step): string =>
  shapeOf(step) === null
    ? [step.pattern, step.root, step.pitchClass, step.at[0]?.string, step.at[0]?.fret].join()
    : [step.pattern, step.semitones].join();

/** Whether the series with help that starts here shows anything that was never seen. */
export function isFirstTime(
  steps: readonly Step[],
  from: number,
  isKnown: (step: Step) => boolean = () => false,
): boolean {
  const seen = new Set(steps.slice(0, from).flatMap((each) => (each.guided ? lessonOf(each) : [])));
  const last = steps.findIndex((each, i) => i >= from && each.last);
  return steps
    .slice(from, last + 1)
    .some((step) => step.guided && !isKnown(step) && !seen.has(lessonOf(step)));
}
