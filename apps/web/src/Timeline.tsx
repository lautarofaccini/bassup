import { For, Show } from "solid-js";
import { tuning } from "./settings.ts";

/** A note on the timeline, in the same unit as its length. */
export interface Lane {
  readonly at: number;
  readonly length: number;
  readonly string: number;
  readonly label: string;
  readonly state?: "good" | "bad" | undefined;
}

const WIDTH = 1000;
const LANE = 34;
const EDGE = 6;

/** The notes as long as they sound, one line per string: what is empty is silence. */
export function Timeline(props: {
  notes: readonly Lane[];
  /** How long everything is. */
  total: number;
  /** Where it goes now, or null when nothing moves. */
  now: number | null;
  /** Distance between two beats, to draw them. */
  beat?: number | undefined;
}) {
  const strings = () => tuning().strings.length;
  const x = (at: number) => EDGE + (at / props.total) * (WIDTH - 2 * EDGE);
  const y = (string: number) => (strings() - 1 - string) * LANE;
  const height = () => strings() * LANE;
  const beats = () =>
    props.beat ? Array.from({ length: Math.ceil(props.total / props.beat) }, (_, i) => i) : [];
  const isOn = ({ at, length }: Lane) =>
    props.now !== null && props.now >= at && props.now < at + length;
  return (
    <svg class="timeline" viewBox={`0 0 ${WIDTH} ${height()}`} aria-hidden="true">
      <For each={beats()}>
        {(beat) => {
          const at = () => x(beat * (props.beat ?? 1));
          return (
            <line
              class="beat"
              classList={{ bar: beat % 4 === 0 }}
              x1={at()}
              x2={at()}
              y1={0}
              y2={height()}
            />
          );
        }}
      </For>
      <For each={tuning().strings}>
        {(_, string) => (
          <line
            class="string"
            x1={0}
            x2={WIDTH}
            y1={y(string()) + LANE / 2}
            y2={y(string()) + LANE / 2}
          />
        )}
      </For>
      <For each={props.notes}>
        {(note) => (
          <g classList={{ on: isOn(note), good: note.state === "good", bad: note.state === "bad" }}>
            <rect
              x={x(note.at)}
              y={y(note.string) + 3}
              width={Math.max(26, x(note.at + note.length) - x(note.at) - 3)}
              height={LANE - 6}
              rx="8"
            />
            <text x={x(note.at) + 13} y={y(note.string) + LANE / 2 + 8}>
              {note.label}
            </text>
          </g>
        )}
      </For>
      <Show when={props.now !== null}>
        <line class="now" x1={x(props.now ?? 0)} x2={x(props.now ?? 0)} y1={0} y2={height()} />
      </Show>
    </svg>
  );
}
