import type { Position } from "@bassup/core";
import { For } from "solid-js";
import { instrument, t, tuning } from "./settings.ts";

const FRET = 60;
const STRING = 34;
const LEFT = 50;
const TOP = 20;
const DOTS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
const isDouble = (fret: number) => fret % 12 === 0;

/** A place on the neck, or between two while the finger moves. */
export interface Place extends Position {
  /** How far a bend pushes the string, in strings. */
  readonly lift?: number;
  /** Written inside: the finger that goes there. */
  readonly label?: string | undefined;
}

/** Shows where a note is: the lowest string at the bottom, like a tab. */
export function Neck(props: {
  at: readonly Place[];
  /** Shown dimmed: the rest of the shape. */
  around?: readonly Place[];
  /** Keeps its room, so what is around does not move when it appears. */
  hidden?: boolean;
}) {
  const shown = () => [...props.at, ...(props.around ?? [])];
  const last = () => Math.max(12, ...shown().map(({ fret }) => Math.ceil(fret)));
  const strings = () => tuning().strings.length;
  const y = (string: number) => TOP + (strings() - 1 - string) * STRING;
  const width = () => LEFT + last() * FRET + 10;
  const height = () => TOP + strings() * STRING + 10;
  const left = () => instrument().handedness === "left";
  const x = (at: number) => (left() ? width() - at : at);
  const spot = (fret: number) => x(fret === 0 ? LEFT - 22 : LEFT + (fret - 0.5) * FRET);
  /** In the middle of the neck, or in two halves at the octave. */
  const inlays = (fret: number) =>
    (isDouble(fret) ? [0.2, 0.8] : [0.5]).map((at) => y(at * (strings() - 1)));
  const dots = () => DOTS.filter((dot) => dot <= last());
  return (
    <svg
      class="neck"
      classList={{ hidden: props.hidden }}
      viewBox={`0 0 ${width()} ${height()}`}
      role="img"
      aria-label={props.at.map(({ fret }) => t().fret(Math.round(fret))).join(", ")}
    >
      <rect
        class="board"
        x={Math.min(x(LEFT), x(LEFT + last() * FRET))}
        y={y(strings() - 1) - 10}
        width={last() * FRET}
        height={(strings() - 1) * STRING + 20}
      />
      <For each={dots()}>
        {(fret) => (
          <>
            <For each={inlays(fret)}>
              {(at) => <circle class="inlay" cx={spot(fret)} cy={at} r="8" />}
            </For>
            <text class="number" x={spot(fret)} y={height() - 4}>
              {fret}
            </text>
          </>
        )}
      </For>
      <For each={Array.from({ length: last() + 1 }, (_, i) => i)}>
        {(fret) => (
          <line
            class={fret === 0 ? "nut" : "fret"}
            x1={x(LEFT + fret * FRET)}
            x2={x(LEFT + fret * FRET)}
            y1={y(strings() - 1) - 10}
            y2={y(0) + 10}
          />
        )}
      </For>
      <For each={tuning().strings}>
        {(_, string) => (
          <line
            class="string"
            classList={{ active: props.at.some((each) => each.string === string()) }}
            x1={x(LEFT)}
            x2={x(width() - 10)}
            y1={y(string())}
            y2={y(string())}
          />
        )}
      </For>
      <For each={props.around}>
        {({ string, fret }) => <circle class="other" cx={spot(fret)} cy={y(string)} r="13" />}
      </For>
      <For each={props.at}>
        {({ string, fret, lift = 0, label }) => (
          <>
            <circle class="spot" cx={spot(fret)} cy={y(string - lift)} r="13" />
            <text class="within" x={spot(fret)} y={y(string - lift) + 6}>
              {label}
            </text>
          </>
        )}
      </For>
    </svg>
  );
}
