import { type Exercise, patternName } from "@bassup/content";
import { degreeName, exerciseSteps, type Position, type Step, seriesOf } from "@bassup/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { createCues } from "./cues.ts";
import { shortName } from "./Exercise.tsx";
import { Neck } from "./Neck.tsx";
import { noteName, stringName } from "./names.ts";
import { instrument, neckOptions, settings, tuning } from "./settings.ts";

/** Time to look at each note, in milliseconds. */
const EACH = 900;
/** The last one stays a bit longer. */
const LAST = 3;

/** Without a shape, so many notes of the exercise are enough. */
const NOTES = 6;
/** These ask what a picture would tell. */
const RIDDLES = new Set(["theory", "ear", "strum"]);

interface Shown {
  /** Null when they are only notes. */
  readonly pattern: string | null;
  readonly steps: readonly Step[];
}

/** Each shape that the exercise teaches, once, or else its first notes. */
function shapesOf(exercise: Exercise): Shown[] {
  const shapes = new Map<string, Shown>();
  const all = exerciseSteps(exercise, instrument(), tuning(), neckOptions(exercise));
  if (all.some(({ prompt }) => RIDDLES.has(prompt))) return [];
  for (const steps of seriesOf(all)) {
    const pattern = steps.find((step) => step.pattern !== null)?.pattern;
    if (pattern && !shapes.has(pattern)) shapes.set(pattern, { pattern, steps });
  }
  if (shapes.size > 0) return [...shapes.values()];
  const places = new Set<string>();
  const notes = all.filter(({ at: [place], shape }) => {
    const key = `${place?.string}-${place?.fret}`;
    if (!place || shape || places.has(key) || places.size === NOTES) return false;
    places.add(key);
    return true;
  });
  return notes.length > 0 ? [{ pattern: null, steps: notes }] : [];
}

const nameOf = ({ pitchClass }: Step) => shortName(noteName(pitchClass));
const labelOf = (step: Step) =>
  step.pattern === null ? nameOf(step) : degreeName(step.semitones ?? 0);

/** The shapes of an exercise, drawn on the neck note by note. Nothing without shapes. */
export function LessonPicture(props: {
  exercise: Exercise;
  /** Plays them once. Not while the microphone waits for a note. */
  sounds?: boolean;
}) {
  const shapes = shapesOf(props.exercise);
  const frames = shapes.flatMap(({ pattern, steps }) =>
    steps.flatMap((step, i) => {
      const frame = { pattern, steps: steps.slice(0, i + 1), step };
      return Array.from({ length: i === steps.length - 1 ? LAST : 1 }, () => frame);
    }),
  );
  const [at, setAt] = createSignal(0);
  const cues = props.sounds && settings.sounds && frames.length > 0 ? createCues() : null;
  /** The frame that already sounded: the last one of a shape is there many times. */
  let last: unknown = null;
  const play = (index: number) => {
    const frame = frames[index];
    const [place] = frame?.step.at ?? [];
    if (!cues || !place || frame === last) return;
    last = frame;
    const midi = (tuning().strings[place.string]?.midi ?? 0) + place.fret;
    cues.strum([{ at: 0, length: EACH / 1000, midi }], tuning().a4Hz, 0.02);
  };
  let passed = 0;
  const timer = setInterval(() => {
    passed++;
    setAt(passed % Math.max(1, frames.length));
    if (passed < frames.length) play(passed);
  }, EACH);
  play(0);
  onCleanup(() => {
    clearInterval(timer);
    cues?.close();
  });
  const placesOf = (steps: readonly Step[]) =>
    steps.flatMap((step) => {
      const [place] = step.at;
      return place ? [{ ...(place as Position), label: labelOf(step) }] : [];
    });
  return (
    <Show when={frames[at()]}>
      {(frame) => (
        <div class="lesson-picture" aria-hidden="true">
          <p>
            <b>{labelOf(frame().step)}</b>
            <span>
              {patternName(frame().pattern ?? "")?.[settings.language] ??
                stringName(frame().step.at[0]?.string ?? 0)}
            </span>
          </p>
          <Neck at={placesOf([frame().step])} around={placesOf(frame().steps.slice(0, -1))} />
        </div>
      )}
    </Show>
  );
}
