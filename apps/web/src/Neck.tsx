import { type InstrumentKind, type Position, stringNumber } from "@bassup/core";
import { For, Show } from "solid-js";
import { isTall } from "./screen.ts";
import { instrument, t, tuning } from "./settings.ts";

/** Room for the number of each string. */
const LEFT = 92;
const DOTS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
const isDouble = (fret: number) => fret % 12 === 0;
/** A narrow screen only shows the frets around the notes: more than these are a whole neck. */
const WINDOW = 5;
const WIDEST_WINDOW = 7;
/** The thinnest and the thickest string. */
const THICK: Record<InstrumentKind, readonly [number, number]> = { bass: [4, 12], guitar: [2, 8] };

/** A place on the neck, or between two while the finger moves. */
export interface Place extends Position {
  /** How far a bend pushes the string, in strings. */
  readonly lift?: number;
  /** Written inside: the finger that goes there. */
  readonly label?: string | undefined;
  readonly finger?: number | null | undefined;
}

/** Inside the spot: the finger that goes there, when it is known. */
export const labelOf = (fret: number, finger: number | null | undefined): string =>
  finger ? String(finger) : fret === 0 ? "0" : "";

const textOf = ({ fret, label, finger }: Place) => label ?? labelOf(fret, finger);

/** One finger over many strings: the first and the last one. */
function barreOf(places: readonly Place[]): [Place, Place] | null {
  const groups = new Map<string, Place[]>();
  for (const place of places) {
    if (!place.finger || place.fret === 0) continue;
    const key = `${place.finger}@${place.fret}`;
    groups.set(key, [...(groups.get(key) ?? []), place]);
  }
  const [longest] = [...groups.values()].toSorted((a, b) => b.length - a.length);
  const [first, last] = [longest?.[0], longest?.at(-1)];
  return first && last && first !== last ? [first, last] : null;
}

/** How thick a string is drawn: the lowest is the thickest. */
export const thickness = (string: number, strings: number): number => {
  const [thinnest, thickest] = THICK[instrument().kind];
  return strings < 2 ? thickest : thickest - (string * (thickest - thinnest)) / (strings - 1);
};

/** Shows where a note is: the lowest string at the bottom, like a tab. */
export function Neck(props: {
  at: readonly Place[];
  /** Shown dimmed: the rest of the shape. */
  around?: readonly Place[];
  /** The string to play on, when the place is not told. */
  string?: number | null | undefined;
  /** The places are a whole chord: the strings without one do not sound. */
  isChord?: boolean | undefined;
  /** Another note that was played instead. */
  played?: Position | undefined;
  state?: "right" | undefined;
}) {
  const fretWidth = () => (isTall() ? 62 : 87);
  /** Upright there is height to spare, and more with the whole neck, which is wider. */
  const gap = () => (isTall() ? (range()[1] - range()[0] < WIDEST_WINDOW ? 70 : 110) : 50);
  const shown = () => [...props.at, ...(props.around ?? [])];
  /** First and last fret in sight. */
  const range = (): [number, number] => {
    const frets = shown().flatMap(({ fret }) => (fret > 0 ? [fret] : []));
    const last = Math.max(0, ...frets.map(Math.ceil), props.played?.fret ?? 0);
    const full: [number, number] = [1, Math.max(12, last)];
    if (!isTall() || shown().length === 0) return full;
    const first = last <= WINDOW ? 1 : Math.max(1, Math.floor(Math.min(...frets)) - 1);
    if (last - first >= WIDEST_WINDOW) return full;
    return [first, Math.max(last, first + WINDOW - 1)];
  };
  const strings = () => tuning().strings.length;
  const bottom = () => strings() * gap();
  const y = (string: number) => (strings() - 1 - string + 0.5) * gap();
  const width = () => LEFT + (range()[1] - range()[0] + 1) * fretWidth() + 4;
  const height = () => bottom() + 34;
  const x = (at: number) => (instrument().handedness === "left" ? width() - at : at);
  const spot = (fret: number) =>
    x(fret === 0 ? LEFT : LEFT + (fret - range()[0] + 0.5) * fretWidth());
  const frets = () => {
    const [first, last] = range();
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  };
  /** In the middle of the neck, or in two halves at the octave. */
  const inlays = (fret: number) =>
    (isDouble(fret) ? [0.25, 0.75] : [0.5]).map((at) => at * bottom());
  const isAsked = (string: number) =>
    props.string === string || props.at.some((each) => each.string === string);
  /** In a chord they would be almost all. */
  const isLit = (string: number) => !props.isChord && isAsked(string);
  const isSilent = (string: number) =>
    props.isChord === true && props.at.length > 0 && !isAsked(string);
  const barre = () => barreOf([...props.at, ...(props.around ?? [])]);
  const isAskedFret = (fret: number) => props.at.some((each) => Math.round(each.fret) === fret);
  const name = () =>
    props.at.map(({ fret }) => t().fret(Math.round(fret))).join(", ") || t().neckName;
  return (
    <svg
      class="neck"
      classList={{ done: props.state === "right" }}
      viewBox={`0 0 ${width()} ${height()}`}
      role="img"
      aria-label={name()}
    >
      <rect
        class="board"
        x={Math.min(x(LEFT), x(width()))}
        y={0}
        width={width() - LEFT}
        height={bottom()}
      />
      <For each={frets()}>
        {(fret, i) => (
          <>
            <line
              class="fret"
              classList={{ nut: fret === 1 }}
              x1={x(LEFT + i() * fretWidth())}
              x2={x(LEFT + i() * fretWidth())}
              y1={0}
              y2={bottom()}
            />
            <Show when={DOTS.includes(fret)}>
              <For each={inlays(fret)}>
                {(at) => <circle class="inlay" cx={spot(fret)} cy={at} r="9" />}
              </For>
            </Show>
            <Show when={isTall() || DOTS.includes(fret) || isAskedFret(fret)}>
              <text
                class="number"
                classList={{ asked: isAskedFret(fret) }}
                x={spot(fret)}
                y={height() - 6}
              >
                {fret}
              </text>
            </Show>
          </>
        )}
      </For>
      <For each={tuning().strings}>
        {(_, string) => (
          <g class="string" classList={{ asked: isLit(string()), silent: isSilent(string()) }}>
            <line
              x1={x(isLit(string()) ? 0 : LEFT)}
              x2={x(width())}
              y1={y(string())}
              y2={y(string())}
              stroke-width={thickness(string(), strings()) + (isLit(string()) ? 10 : 0)}
            />
            <rect x={Math.min(x(0), x(76))} y={y(string()) - 23} width="76" height="46" />
            <text x={x(38)} y={y(string()) + 9}>
              {isSilent(string()) ? "×" : t().ordinal(stringNumber(tuning(), string()))}
            </text>
          </g>
        )}
      </For>
      <Show when={barre()}>
        {(ends) => (
          <line
            class="barre"
            classList={{ on: props.isChord }}
            x1={spot(ends()[0].fret)}
            x2={spot(ends()[1].fret)}
            y1={y(ends()[0].string)}
            y2={y(ends()[1].string)}
          />
        )}
      </Show>
      <For each={props.around}>
        {(place) => (
          <>
            <circle class="other" cx={spot(place.fret)} cy={y(place.string)} r="16" />
            <text class="beside" x={spot(place.fret)} y={y(place.string) + 7}>
              {textOf(place)}
            </text>
          </>
        )}
      </For>
      <Show when={props.played}>
        {(wrong) => (
          <g class="played">
            <Show when={props.at.find(({ string }) => string === wrong().string)}>
              {(asked) => {
                const side = () => Math.sign(spot(asked().fret) - spot(wrong().fret)) || 1;
                const tip = () => spot(asked().fret) - side() * 36;
                return (
                  <path
                    d={`M${spot(wrong().fret) + side() * 26} ${y(wrong().string)}H${tip()}m${-14 * side()} -14l${14 * side()} 14l${-14 * side()} 14`}
                  />
                );
              }}
            </Show>
            <circle cx={spot(wrong().fret)} cy={y(wrong().string)} r="21" />
            <path d={`M${spot(wrong().fret) - 8} ${y(wrong().string) - 8}l16 16m0 -16l-16 16`} />
          </g>
        )}
      </Show>
      <For each={props.at}>
        {(place) => {
          const { string, fret, lift = 0 } = place;
          return (
            <>
              <circle class="spot" cx={spot(fret)} cy={y(string - lift)} r="22" />
              <Show
                when={props.state === "right"}
                fallback={
                  <text class="within" x={spot(fret)} y={y(string - lift) + 10}>
                    {textOf(place)}
                  </text>
                }
              >
                <path class="tick" d={`M${spot(fret) - 10} ${y(string - lift) + 1}l7 7l13 -15`} />
              </Show>
            </>
          );
        }}
      </For>
    </svg>
  );
}
