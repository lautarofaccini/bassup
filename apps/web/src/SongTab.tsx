import { type PlacedNote, type SongBar, type SongMark, tabLabel } from "@bassup/core";
import { createEffect, createMemo, For, Show } from "solid-js";
import { t } from "./settings.ts";

const BEAT = 104;
const LANE = 24;
const TOP = 18;
const BOTTOM = 18;
/** The first number does not touch the line of the bar. */
const BEFORE = 13;
/** Told also without colors. */
const SIGNS: Record<SongMark, string> = {
  right: "✓",
  early: "←",
  late: "→",
  wrong: "✕",
  missed: "○",
  short: "−",
  long: "+",
  free: "",
};

/** Some bars of a song, as long as they last. It follows what is played by itself. */
export function SongTab(props: {
  bars: readonly SongBar[];
  notes: readonly PlacedNote[];
  strings: number;
  /** Bars to show. The second one is left out. */
  first: number;
  last: number;
  /** Bars that are used. The rest is dimmed. */
  from: number;
  to: number;
  /** Quarter notes since the start of the song, or null when nothing moves. */
  now: number | null;
  marks?: ReadonlyMap<PlacedNote, SongMark> | undefined;
}) {
  const y = (string: number) => TOP + (props.strings - 1 - string) * LANE + LANE / 2;
  const lines = () => TOP + props.strings * LANE;
  const shown = createMemo(() =>
    props.bars.slice(props.first, props.last).map((bar, i) => ({
      ...bar,
      index: props.first + i,
      notes: props.notes.filter(
        ({ at }) => at >= bar.at - 0.001 && at < bar.at + bar.beats - 0.001,
      ),
    })),
  );
  const current = createMemo(() => {
    const { now } = props;
    if (now === null) return null;
    return shown().find(({ at, beats }) => now >= at && now < at + beats)?.index ?? null;
  });
  const places = new Map<number, HTMLElement>();
  createEffect(() => {
    const index = current();
    if (index !== null) places.get(index)?.scrollIntoView({ block: "nearest" });
  });
  return (
    <ol class="sheet">
      <For each={shown()}>
        {(bar) => {
          const x = (at: number) => BEFORE + (at - bar.at) * BEAT;
          const width = bar.beats * BEAT;
          return (
            <li
              ref={(element) => places.set(bar.index, element)}
              class="measure"
              classList={{ out: bar.index < props.from || bar.index >= props.to }}
              style={{ width: `calc(${bar.beats} * var(--beat))` }}
            >
              <svg
                viewBox={`0 0 ${width} ${lines() + BOTTOM}`}
                role="img"
                aria-label={`${t().bar(bar.index + 1)}: ${bar.notes.map(tabLabel).join(" ")}`}
              >
                <text class="count" x="4" y="13">
                  {bar.index + 1}
                </text>
                <For each={Array.from({ length: Math.ceil(bar.beats) }, (_, i) => i)}>
                  {(beat) => (
                    <line class="beat" x1={beat * BEAT} x2={beat * BEAT} y1={TOP} y2={lines()} />
                  )}
                </For>
                <For each={Array.from({ length: props.strings }, (_, i) => i)}>
                  {(string) => (
                    <line class="string" x1="0" x2={width} y1={y(string)} y2={y(string)} />
                  )}
                </For>
                <For each={bar.notes}>
                  {(note) => {
                    const mark = () => props.marks?.get(note);
                    const label = tabLabel(note);
                    return (
                      <g
                        classList={{
                          good: mark() === "right",
                          bad: mark() !== undefined && mark() !== "right" && mark() !== "free",
                        }}
                      >
                        <line
                          class="long"
                          x1={x(note.at)}
                          x2={Math.max(
                            x(note.at),
                            note.fret === null
                              ? 0
                              : Math.min(width, x(note.at + note.length) - 0.4 * BEFORE),
                          )}
                          y1={y(note.string)}
                          y2={y(note.string)}
                        />
                        <rect
                          class="back"
                          x={x(note.at) - 6 - 5 * label.length}
                          y={y(note.string) - 11}
                          width={12 + 10 * label.length}
                          height="22"
                          rx="5"
                        />
                        <text class="value" x={x(note.at)} y={y(note.string) + 6}>
                          {label}
                        </text>
                        <Show when={mark()}>
                          {(now) => (
                            <text class="value sign" x={x(note.at)} y={lines() + 14}>
                              {SIGNS[now()]}
                            </text>
                          )}
                        </Show>
                      </g>
                    );
                  }}
                </For>
                <Show when={current() === bar.index}>
                  <line
                    class="now"
                    x1={x(props.now ?? 0)}
                    x2={x(props.now ?? 0)}
                    y1={TOP}
                    y2={lines()}
                  />
                </Show>
              </svg>
            </li>
          );
        }}
      </For>
    </ol>
  );
}
