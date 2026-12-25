import {
  type Fingering,
  type PlacedNote,
  type SongBar,
  type SongMark,
  tabLabel,
} from "@bassup/core";
import { createEffect, createMemo, For, Show } from "solid-js";
import { pluckSign } from "./fingering.ts";
import { t } from "./settings.ts";

const BEAT = 104;
const LANE = 24;
const TOP = 18;
/** Room for the left hand over the strings. */
const HAND = 16;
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
  /** The left hand goes over the strings, and the right one under them. */
  fingers?: ReadonlyMap<PlacedNote, Fingering> | undefined;
  chosen?: PlacedNote | null;
  onChoose?: ((note: PlacedNote) => void) | undefined;
}) {
  const top = TOP + HAND;
  const y = (string: number) => top + (props.strings - 1 - string) * LANE + LANE / 2;
  const lines = () => top + props.strings * LANE;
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
                role={props.onChoose ? "group" : "img"}
                aria-label={`${t().bar(bar.index + 1)}: ${bar.notes.map(tabLabel).join(" ")}`}
              >
                <text class="count" x="4" y="13">
                  {bar.index + 1}
                </text>
                <For each={Array.from({ length: Math.ceil(bar.beats) }, (_, i) => i)}>
                  {(beat) => (
                    <line class="beat" x1={beat * BEAT} x2={beat * BEAT} y1={top} y2={lines()} />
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
                    const fingers = () => props.fingers?.get(note);
                    /** The fingers of a chord go side by side. */
                    const together = bar.notes.filter(({ at }) => at === note.at);
                    const side = (together.indexOf(note) - (together.length - 1) / 2) * 10;
                    const isAlone = together.length === 1;
                    /** It takes the room up to the notes at its sides, and as long as it sounds. */
                    const room = Math.min(
                      0.5,
                      ...bar.notes.flatMap(({ at }) =>
                        at === note.at ? [] : [Math.abs(at - note.at)],
                      ),
                    );
                    const next = Math.min(
                      ...bar.notes.flatMap(({ at }) => (at > note.at ? [at] : [])),
                      bar.at + bar.beats,
                    );
                    const end = Math.max(
                      note.at + room / 2,
                      Math.min(note.at + note.length, next) - room / 2,
                    );
                    const choose = () => props.onChoose?.(note);
                    return (
                      // biome-ignore lint/a11y/noStaticElementInteractions: it is a button when it can be chosen.
                      <g
                        role={props.onChoose ? "button" : undefined}
                        tabindex={props.onChoose ? 0 : undefined}
                        aria-label={props.onChoose ? `${t().fretLabel} ${label}` : undefined}
                        onClick={choose}
                        onKeyDown={(event) => event.key === "Enter" && choose()}
                        classList={{
                          good: mark() === "right",
                          chosen: props.chosen === note,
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
                        <Show when={props.onChoose}>
                          <rect
                            class="touch"
                            x={x(note.at) - (room * BEAT) / 2}
                            y={isAlone ? 0 : y(note.string) - LANE / 2}
                            width={(end - note.at + room / 2) * BEAT}
                            height={isAlone ? lines() + BOTTOM : LANE}
                          />
                        </Show>
                        <text class="value" x={x(note.at)} y={y(note.string) + 6}>
                          {label}
                        </text>
                        <Show when={fingers()?.left}>
                          <text class="left-finger" x={x(note.at) + side} y={top - 4}>
                            {fingers()?.left}
                          </text>
                        </Show>
                        <Show when={!mark() && fingers()?.right}>
                          {(finger) => (
                            <text class="right-finger" x={x(note.at) + side} y={lines() + 14}>
                              {pluckSign(finger())}
                            </text>
                          )}
                        </Show>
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
                    y1={top}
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
