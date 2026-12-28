import type { ExerciseSpec, Step } from "./exercise.ts";
import type { Tuning } from "./instrument.ts";
import type { ItemProgress } from "./neck-map.ts";

/** Leitner boxes: each time it is known, it waits longer to come back. */
export interface Skill {
  readonly box: number;
  readonly dueAt: number;
}

const DAY = 86_400_000;
/** Days until the next review, by box. */
const WAIT = [0, 1, 2, 4, 8, 16, 32];

/** Repeating it before it is due neither helps nor postpones it. */
export function review(skill: Skill | undefined, right: boolean, now: number): Skill {
  if (!right) return { box: 0, dueAt: now };
  if (skill && now < skill.dueAt) return skill;
  const box = Math.min((skill?.box ?? 0) + 1, WAIT.length - 1);
  return { box, dueAt: now + (WAIT[box] ?? 0) * DAY };
}

export type Level = "failed" | "learning" | "known";
const KNOWN_BOX = 3;

export const levelOf = ({ box }: Pick<Skill, "box">): Level =>
  box === 0 ? "failed" : box < KNOWN_BOX ? "learning" : "known";

/** What a session starts with: failed first, then due, new and known. */
export function startingProgress(skill: Skill | undefined, now: number): ItemProgress {
  const due = skill !== undefined && skill.dueAt <= now;
  const weight = !skill ? 1 : !due ? 0.3 : skill.box === 0 ? 4 : 2;
  return { asked: 0, right: 0, weight };
}

/** Item of a note on a string, whatever the string is called. */
export const noteItem = (tuning: Tuning, string: number, pitchClass: number, midi?: number) =>
  `string:${tuning.strings[string]?.midi}:${pitchClass}${octaveOf(tuning, string, midi)}`;

/**
 * Knowing an open string says nothing about its octave on the neck. Only for who is asked for
 * that place, and not for the note anywhere.
 */
function octaveOf(tuning: Tuning, string: number | null, midi: number | null = null): string {
  const open = string === null ? undefined : tuning.strings[string]?.midi;
  const octave = open === undefined || midi === null ? 0 : Math.floor((midi - open) / 12);
  return octave > 0 ? `:${octave}` : "";
}

/**
 * What is being learned, whatever the exercise. A note is tied to the open
 * string and not to its number, so tunings that share a string share it too.
 */
export function itemKey(
  spec: ExerciseSpec,
  tuning: Tuning,
  {
    string,
    pitchClass,
    pattern,
    semitones,
    midi,
    root,
    chord,
    shape,
  }: Pick<Step, "string" | "pitchClass" | "pattern" | "semitones"> &
    Partial<Pick<Step, "midi" | "root" | "chord" | "shape">>,
): string {
  // The strings of a chord are only shown one by one: what is learned is the chord.
  if (shape || spec.kind === "chords") return `chord:${root}:${chord}`;
  if (spec.kind === "ear") return `ear:${pattern}:${semitones}`;
  if (spec.kind === "theory") return `theory:${pattern}:${semitones}`;
  if (pattern !== null) return `pattern:${pattern}:${semitones}`;
  if (spec.kind === "cycle") return `cycle:${spec.semitones}:${pitchClass}`;
  const open = string === null ? "any" : tuning.strings[string]?.midi;
  // Following the frets in order says little about knowing the note.
  const kind = spec.kind === "chromatic" ? "chromatic" : "string";
  return `${kind}:${open}:${pitchClass}${octaveOf(tuning, string, midi)}`;
}

/** The latest step answered in an exercise. */
export type LastStep = Pick<Step, "partial" | "string" | "pitchClass" | "pattern" | "root"> & {
  readonly index: number;
};

/**
 * Where to go on: the next series, or the same one if it was left halfway.
 * From the start when the exercise is not the same anymore.
 */
export function resumeAt(steps: readonly Step[], last: LastStep | null): number {
  const places = steps.flatMap((step, i) =>
    step.index === last?.index && !step.rehearsal ? [i] : [],
  );
  // The notes in the middle are asked twice: with the part before and with the one after.
  const at = places.findLast((i) => steps[i]?.partial === last?.partial) ?? places[0] ?? -1;
  const step = steps[at];
  const isSame = (["string", "pitchClass", "pattern", "root"] as const).every(
    (key) => step?.[key] === last?.[key],
  );
  if (!step || step.guided || !isSame) return 0;
  if (step.last) return (at + 1) % steps.length;
  const before = steps.slice(0, at);
  const guided = before.findLastIndex((each) => each.guided);
  return before.slice(0, guided + 1).findLastIndex((each) => !each.guided) + 1;
}

/** Latest attempts that tell how an exercise is going. */
export const RECENT = 20;

export interface ExerciseHistory {
  readonly exerciseId: string;
  /** Up to RECENT. None when it was only practised without a microphone. */
  readonly asked: number;
  readonly right: number;
  /** Different days among them. */
  readonly days: number;
  readonly lastAt: number;
}
