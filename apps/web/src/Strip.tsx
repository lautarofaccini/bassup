import { degreeName, type Step } from "@bassup/core";
import { For, Show } from "solid-js";
import { shortName } from "./Exercise.tsx";
import { noteName } from "./names.ts";
import { isFlat } from "./screen.ts";

const COLUMNS = 8;
/** The line that is played and the next one. */
const LINES = 2;

/** How a note of the strip went: right, or the name of what was played instead. */
export type Verdict = true | string;

/** All the notes that have to be played in a row, and where it goes. */
export function Strip(props: {
  notes: readonly Step[];
  active: number;
  verdicts: ReadonlyMap<number, Verdict>;
}) {
  const label = ({ prompt, guided, rehearsal, pitchClass, semitones }: Step, i: number) => {
    const isTold = guided || rehearsal || prompt === "note" || props.verdicts.get(i) === true;
    if (prompt === "degree" && !guided && !rehearsal) return degreeName(semitones ?? 0);
    return isTold ? shortName(noteName(pitchClass)) : "·";
  };
  const columns = () => Math.min(COLUMNS, props.notes.length);
  const lines = () => (isFlat() ? 1 : LINES);
  const first = () => {
    const last = Math.max(0, Math.ceil(props.notes.length / columns()) - lines());
    return columns() * Math.min(last, Math.floor(Math.max(0, props.active) / columns()));
  };
  const shown = () =>
    props.notes.map((note, i) => ({ note, i })).slice(first(), first() + lines() * columns());
  return (
    <ol class="series" style={{ "--columns": columns() }}>
      <For each={shown()}>
        {({ note, i }) => {
          const verdict = () => props.verdicts.get(i);
          const wrong = () => (typeof verdict() === "string" ? verdict() : undefined);
          return (
            <li
              classList={{
                active: i === props.active,
                good: verdict() === true,
                bad: wrong() !== undefined,
              }}
            >
              {label(note, i)}
              <Show when={wrong()} fallback={<small>{verdict() ? "✓" : "\u00a0"}</small>}>
                {(name) => <small>{name()}</small>}
              </Show>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
