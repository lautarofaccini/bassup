import type { Position } from "@bassup/core";
import { For } from "solid-js";
import { instrument, t, tuning } from "./settings.ts";

const FRET = 60;
const STRING = 34;
const LEFT = 50;
const TOP = 20;
const DOTS = [3, 5, 7, 9, 12];

/** Shows where a note is: the lowest string at the bottom, like a tab. */
export function Neck(props: {
  string: number;
  frets: readonly number[];
  /** Shown dimmed: the same note on the other strings. */
  others?: readonly Position[];
}) {
  const last = 12;
  const strings = () => tuning().strings.length;
  const y = (string: number) => TOP + (strings() - 1 - string) * STRING;
  const width = LEFT + last * FRET + 10;
  const height = () => TOP + strings() * STRING + 10;
  const left = () => instrument().handedness === "left";
  const x = (at: number) => (left() ? width - at : at);
  const spot = (fret: number) => x(fret === 0 ? LEFT - 22 : LEFT + (fret - 0.5) * FRET);
  return (
    <svg
      class="neck"
      viewBox={`0 0 ${width} ${height()}`}
      role="img"
      aria-label={props.frets.map((fret) => t().fret(fret)).join(", ")}
    >
      <For each={Array.from({ length: last + 1 }, (_, i) => i)}>
        {(fret) => (
          <line
            class={fret === 0 ? "nut" : "fret"}
            x1={x(LEFT + fret * FRET)}
            x2={x(LEFT + fret * FRET)}
            y1={y(strings() - 1)}
            y2={y(0)}
          />
        )}
      </For>
      <For each={DOTS}>
        {(fret) => (
          <text class="number" x={spot(fret)} y={height() - 6}>
            {fret}
          </text>
        )}
      </For>
      <For each={tuning().strings}>
        {(_, string) => (
          <line
            class="string"
            classList={{ active: string() === props.string }}
            x1={x(LEFT)}
            x2={x(width - 10)}
            y1={y(string())}
            y2={y(string())}
          />
        )}
      </For>
      <For each={props.others}>
        {({ string, fret }) => <circle class="other" cx={spot(fret)} cy={y(string)} r="13" />}
      </For>
      <For each={props.frets}>
        {(fret) => <circle class="spot" cx={spot(fret)} cy={y(props.string)} r="13" />}
      </For>
    </svg>
  );
}
