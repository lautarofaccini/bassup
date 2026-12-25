import { SLOTS_PER_BAR, SLOTS_PER_BEAT, type TabNote, type Tuning, tabLabel } from "@bassup/core";
import { createEffect, createMemo, For, Index, on, Show } from "solid-js";
import { t } from "./settings.ts";

const SLOT = 26;
const LANE = 24;
const TOP = 18;
const WIDTH = SLOTS_PER_BAR * SLOT;

/** A place of the tablature: a note, or where one could go. */
export interface TabPlace {
  readonly slot: number;
  readonly string: number;
  readonly note: TabNote | null;
}

/** One drawing for each bar, the highest string on top. */
export function Tab(props: {
  notes: readonly TabNote[];
  bars: number;
  tuning: Tuning;
  /** Bars that are used. The rest is dimmed. */
  from: number;
  to: number;
  /** Bar that sounds now, with its fraction. */
  now: number | null;
  cursor: Omit<TabPlace, "note">;
  onChoose: (place: TabPlace) => void;
}) {
  const strings = () => props.tuning.strings.length;
  const y = (string: number) => TOP + (strings() - 1 - string) * LANE + LANE / 2;
  const height = () => TOP + strings() * LANE;
  const byBar = createMemo(() => {
    const bars: TabNote[][] = Array.from({ length: props.bars }, () => []);
    for (const note of props.notes) bars[Math.floor(note.slot / SLOTS_PER_BAR)]?.push(note);
    return bars;
  });
  const isAt = ({ slot, string }: TabNote) =>
    slot === props.cursor.slot && string === props.cursor.string;
  const isHere = (bar: number) => Math.floor(props.cursor.slot / SLOTS_PER_BAR) === bar;
  const x = ({ slot }: Pick<TabNote, "slot">) => ((slot % SLOTS_PER_BAR) + 0.5) * SLOT;

  function choose(event: MouseEvent, bar: number, notes: readonly TabNote[]) {
    const box = (event.currentTarget as Element).getBoundingClientRect();
    // From the keyboard there is no place: the first note of the bar.
    if (event.detail === 0) {
      const note = notes[0] ?? null;
      const slot = note?.slot ?? bar * SLOTS_PER_BAR;
      return props.onChoose({ slot, string: note?.string ?? 0, note });
    }
    const across = ((event.clientX - box.left) / box.width) * SLOTS_PER_BAR;
    const place = Math.min(SLOTS_PER_BAR - 1, Math.max(0, Math.floor(across)));
    const down = ((event.clientY - box.top) / box.height) * height() - TOP;
    const string = strings() - 1 - Math.min(strings() - 1, Math.max(0, Math.floor(down / LANE)));
    const slot = bar * SLOTS_PER_BAR + place;
    // A finger is wider than a sixteenth.
    const near = notes
      .filter((note) => note.string === string && Math.abs(note.slot - slot) <= 1)
      .sort((a, b) => Math.abs(a.slot - slot) - Math.abs(b.slot - slot))[0];
    props.onChoose({ slot, string, note: near ?? null });
  }

  let list: HTMLDivElement | undefined;
  const inSight = createMemo(() =>
    Math.floor(props.now === null ? props.cursor.slot / SLOTS_PER_BAR : props.now),
  );
  createEffect(
    on(inSight, (bar) => list?.children[bar]?.scrollIntoView({ block: "nearest" }), {
      defer: true,
    }),
  );
  return (
    <div class="tab" ref={list}>
      <Index each={byBar()}>
        {(notes, bar) => (
          <button
            type="button"
            class="measure"
            classList={{ out: bar < props.from || bar >= props.to }}
            aria-label={`${t().bar(bar + 1)}: ${notes().map(tabLabel).join(" ")}`}
            onClick={(event) => choose(event, bar, notes())}
          >
            <svg viewBox={`0 0 ${WIDTH} ${height()}`} aria-hidden="true">
              <text class="count" x="4" y="13">
                {bar + 1}
              </text>
              <For each={[0, 1, 2, 3]}>
                {(beat) => (
                  <line
                    class="beat"
                    x1={beat * SLOTS_PER_BEAT * SLOT}
                    x2={beat * SLOTS_PER_BEAT * SLOT}
                    y1={TOP}
                    y2={height()}
                  />
                )}
              </For>
              <For each={props.tuning.strings}>
                {(_, string) => (
                  <line class="string" x1="0" x2={WIDTH} y1={y(string())} y2={y(string())} />
                )}
              </For>
              <For each={notes()}>
                {(note) => (
                  <g classList={{ chosen: isAt(note) }}>
                    <line
                      class="long"
                      x1={x(note)}
                      x2={Math.min(WIDTH, x(note) + (note.length - 0.6) * SLOT)}
                      y1={y(note.string)}
                      y2={y(note.string)}
                    />
                    <rect
                      class="back"
                      x={x(note) - 6 - 5 * tabLabel(note).length}
                      y={y(note.string) - 11}
                      width={12 + 10 * tabLabel(note).length}
                      height="22"
                      rx="5"
                    />
                    <text class="value" x={x(note)} y={y(note.string) + 6}>
                      {tabLabel(note)}
                    </text>
                  </g>
                )}
              </For>
              <Show when={isHere(bar)}>
                <rect
                  class="cursor"
                  x={x(props.cursor) - SLOT / 2}
                  y={y(props.cursor.string) - LANE / 2}
                  width={SLOT}
                  height={LANE}
                />
              </Show>
              <Show when={props.now !== null && Math.floor(props.now) === bar}>
                <line
                  class="now"
                  x1={((props.now ?? 0) - bar) * WIDTH}
                  x2={((props.now ?? 0) - bar) * WIDTH}
                  y1={TOP}
                  y2={height()}
                />
              </Show>
            </svg>
          </button>
        )}
      </Index>
    </div>
  );
}
