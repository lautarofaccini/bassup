import {
  degreeName,
  type PluckFinger,
  type Step,
  stringNumber,
  type Technique,
} from "@bassup/core";
import { createMemo, For, Show } from "solid-js";
import { shortName } from "./Exercise.tsx";
import { pluckSign } from "./fingering.ts";
import { chordTitle, noteName, stringName } from "./names.ts";
import { isFlat } from "./screen.ts";
import { t, tuning } from "./settings.ts";

/** Places in each line, by notes per beat: the bars stay aligned. */
const COLUMNS: Record<number, number> = { 1: 4, 2: 8, 3: 6, 4: 8 };

/** How tablatures write it. */
const SIGNS: Record<Technique, string> = {
  hammer: "h",
  pull: "p",
  slide: "/",
  bend: "b",
  vibrato: "~",
};

/** Lines in sight: the one that is played and the next. */
const LINES = 2;
/** At the end, those of a long series that have something to fix. */
const RESULT_LINES = 4;

/** Two strings or positions in each line. */
const FINGER_COLUMNS = 8;

const hasRests = (series: readonly Step[]) => series.some(({ slot }) => slot !== null);
/** Lines and tunes are read by degrees. */
const isLine = (series: readonly Step[]) =>
  series.some(({ slot, semitones }) => slot !== null && semitones !== null);
const hasFingers = (series: readonly Step[]) => series.some(({ finger }) => finger !== null);

/** The big text while a series is played. */
export function seriesHeading(step: Step | undefined): string {
  if (!step) return "";
  if (step.shape) return chordTitle(step.shape.root, step.shape.chord);
  const [at] = step.at;
  if (step.rings && at) return stringName(at.string);
  if (step.finger !== null && at) return t().fret(at.fret);
  return noteName(step.pitchClass);
}

/** What to know before playing a series, if anything. */
export function seriesHint(series: readonly Step[]): string | undefined {
  if (isLine(series) || series.some(({ shape }) => shape)) return undefined;
  return hasRests(series) ? t().rhythmHint : undefined;
}

/** The notes of a series, with its rests. */
export function Series(props: {
  steps: readonly Step[];
  /** The number of the note at each place, or null for a rest. */
  grid: readonly (number | null)[];
  notesPerBeat: number;
  /** The place that is on now. */
  active: number | null;
  result: {
    readonly notes: readonly { readonly right: boolean; readonly lateMs: number | null }[];
  } | null;
  /** Instead of how late each note was. */
  under?: ((note: number) => string) | undefined;
  /** Finger of the right hand for each note. */
  fingers?: readonly (PluckFinger | null)[] | undefined;
}) {
  const label = (slot: number, step: Step | undefined) => {
    // A chord is named where it starts, and the rest are the beats.
    const { shape } = step ?? {};
    if (shape && slot % (4 * props.notesPerBeat) === 0) {
      return shortName(chordTitle(shape.root, shape.chord));
    }
    if (step?.rings && step.string !== null) return stringNumber(tuning(), step.string);
    if (step && step.slot === null) {
      return step.finger ?? shortName(noteName(step.pitchClass));
    }
    if (isLine(props.steps)) return step ? degreeName(step.semitones ?? 0) : "·";
    const within = slot % props.notesPerBeat;
    const beat = Math.floor(slot / props.notesPerBeat) % 4;
    return within === 0 ? beat + 1 : (t().offbeats[props.notesPerBeat]?.[within - 1] ?? "·");
  };
  const signOf = (note: number | null) => {
    const how = note === null ? null : props.steps[note]?.how;
    if (how) return SIGNS[how];
    const finger = note === null ? null : props.fingers?.[note];
    return finger ? pluckSign(finger) : "\u00a0";
  };
  const columns = () =>
    hasFingers(props.steps) ? FINGER_COLUMNS : (COLUMNS[props.notesPerBeat] ?? 4);
  /** All of the lines, or the ones with mistakes. */
  const linesToFix = (all: readonly { note: number | null; slot: number }[]) => {
    const lines = Array.from({ length: Math.ceil(all.length / columns()) }, (_, i) =>
      all.slice(i * columns(), (i + 1) * columns()),
    );
    const isWrong = ({ note }: { note: number | null }) =>
      note !== null && props.result?.notes[note]?.right === false;
    const wrong = lines.filter((line) => line.some(isWrong));
    const room = isFlat() ? 1 : RESULT_LINES;
    return (lines.length > room && wrong.length > 0 ? wrong : lines).slice(0, room).flat();
  };
  const places = createMemo(() => {
    const all = props.grid.map((note, slot) => ({ note, slot }));
    if (props.under && props.result) return linesToFix(all);
    // After playing, the first line with something to fix.
    const wrong = props.result?.notes.findIndex(({ right }) => !right) ?? -1;
    const now = wrong >= 0 ? props.grid.indexOf(wrong) : (props.active ?? 0);
    const lines = isFlat() ? 1 : LINES;
    const last = Math.max(0, Math.ceil(all.length / columns()) - lines);
    const first = Math.min(last, Math.floor(Math.max(0, now) / columns()));
    return all.slice(first * columns(), (first + lines) * columns());
  });
  return (
    <ol class="series" style={{ "--columns": columns() }}>
      <For each={places()}>
        {({ note, slot }) => {
          const judged = () => (note === null ? undefined : props.result?.notes[note]);
          return (
            <li
              classList={{
                rest: note === null,
                active: slot === props.active,
                beat: props.notesPerBeat > 1 && slot % props.notesPerBeat === 0,
                good: judged()?.right === true,
                bad: judged()?.right === false,
              }}
            >
              {label(slot, note === null ? undefined : props.steps[note])}
              <Show when={judged()} fallback={<small class="pluck">{signOf(note)}</small>}>
                {(each) => {
                  const late = () => each().lateMs;
                  const text = () => (late() === null ? "–" : t().late(late() ?? 0));
                  return <small>{props.under?.(note ?? 0) ?? text()}</small>;
                }}
              </Show>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
