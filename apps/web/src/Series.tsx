import { degreeName, pitchClassName, type Step, type TempoResult } from "@bassup/core";
import { For, Show } from "solid-js";
import { settings, t } from "./settings.ts";

/** Places in each line, by notes per beat: the bars stay aligned. */
const COLUMNS: Record<number, number> = { 1: 4, 2: 8, 3: 6, 4: 8 };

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
  const [at] = step.at;
  if (step.finger !== null && at) return t().fret(at.fret);
  return pitchClassName(step.pitchClass, settings.notation);
}

/** What to know before playing a series, if anything. */
export function seriesHint(series: readonly Step[]): string {
  if (isLine(series)) return "\u00a0";
  if (hasRests(series)) return t().rhythmHint;
  return hasFingers(series) ? t().fingersHint : "\u00a0";
}

/** The notes of a series, with its rests. */
export function Series(props: {
  steps: readonly Step[];
  /** The number of the note at each place, or null for a rest. */
  grid: readonly (number | null)[];
  notesPerBeat: number;
  /** The place that is on now. */
  active: number | null;
  result: TempoResult | null;
}) {
  const label = (slot: number, step: Step | undefined) => {
    if (step && step.slot === null) {
      return step.finger ?? pitchClassName(step.pitchClass, settings.notation);
    }
    if (isLine(props.steps)) return step ? degreeName(step.semitones ?? 0) : "·";
    const within = slot % props.notesPerBeat;
    const beat = Math.floor(slot / props.notesPerBeat) % 4;
    return within === 0 ? beat + 1 : (t().offbeats[props.notesPerBeat]?.[within - 1] ?? "·");
  };
  return (
    <ol
      class="series"
      classList={{ aligned: hasRests(props.steps) || hasFingers(props.steps) }}
      style={{
        "--columns": hasFingers(props.steps) ? FINGER_COLUMNS : COLUMNS[props.notesPerBeat],
      }}
    >
      <For each={props.grid}>
        {(note, slot) => {
          const judged = () => (note === null ? undefined : props.result?.notes[note]);
          return (
            <li
              classList={{
                rest: note === null,
                active: slot() === props.active,
                good: judged()?.right === true,
                bad: judged()?.right === false,
              }}
            >
              {label(slot(), note === null ? undefined : props.steps[note])}
              <Show when={judged()} fallback={<small>{"\u00a0"}</small>}>
                {(each) => {
                  const late = () => each().lateMs;
                  return <small>{late() === null ? "–" : t().late(late() ?? 0)}</small>;
                }}
              </Show>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
