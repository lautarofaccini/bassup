import type { Technique, TechniqueEvent } from "./technique.ts";
import { judgeTempo, type PlayedNote, type TempoNote, type TempoResult } from "./tempo.ts";

export interface LegatoNote extends TempoNote {
  readonly midi: number;
  /** What the left hand does: reaches this note, or moves its pitch. Null for a plain pluck. */
  readonly how: Technique | null;
}

export interface LegatoResult extends TempoResult {
  /** Notes in their place that were plucked again, or whose pitch did not move. */
  readonly plain: number;
}

/** A note heard this close to a change of pitch is that change, in seconds. */
const SAME = 0.12;
/** Semitones that a bend has to go up: a fret, a bit short. */
const BENT = 0.6;
/** Notes that a good run may have without its technique, out of those that ask for it. */
const PLAIN = 0.25;

const moves = (how: Technique | null) => how === "bend" || how === "vibrato";

/**
 * Judges a run where some notes are not plucked. Between a hammer-on and a slide the sound
 * tells little, so any way of reaching the note without plucking is right.
 */
export function judgeLegato(
  asked: readonly LegatoNote[],
  played: readonly PlayedNote[],
  events: readonly TechniqueEvent[],
  spacing: number,
): LegatoResult {
  const reached = events.filter(({ technique }) => !moves(technique));
  const wanted = reached.filter(({ from, to }) =>
    asked.some(
      ({ how, midi }, i) =>
        how !== null &&
        !moves(how) &&
        Math.round(to) === midi &&
        Math.round(from) === asked[i - 1]?.midi,
    ),
  );
  const isMoved = asked.some(({ how }) => moves(how));
  const plucked = played.filter(({ attack, midi }) => {
    if (wanted.some(({ at }) => Math.abs(at - attack) < SAME)) return false;
    // The string that is pulled aside sounds like the next frets.
    return !isMoved || asked.some((note) => note.midi % 12 === midi % 12);
  });
  const notes = [
    ...plucked,
    ...wanted.map(({ at, to }) => ({ attack: at, midi: Math.round(to) })),
  ].toSorted((a, b) => a.attack - b.attack);
  const run = judgeTempo(asked, notes, spacing);
  const isPlain = asked.map(({ at, how, midi }, i) => {
    const note = run.notes[i];
    if (how === null || !note?.right) return false;
    const start = at + run.offset + (note.lateMs ?? 0) / 1000;
    if (!moves(how)) return !wanted.some((each) => Math.abs(each.at - start) < SAME);
    return !events.some(
      ({ technique, at: when, from, to }) =>
        when > start - SAME &&
        when < start + spacing &&
        Math.abs(from - midi) < 1 &&
        (how === "vibrato" ? technique === "vibrato" : technique === "bend" && to - from >= BENT),
    );
  });
  const plain = isPlain.filter(Boolean).length;
  const asks = asked.filter(({ how }) => how !== null).length;
  return {
    ...run,
    notes: run.notes.map((note, i) => (isPlain[i] ? { ...note, right: false } : note)),
    right: run.right - plain,
    plain,
    clean: run.clean && plain <= PLAIN * asks,
    perfect: run.perfect && plain === 0,
  };
}
