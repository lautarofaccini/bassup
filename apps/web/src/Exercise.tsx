import { DOWN, type PluckFinger, stringNumber } from "@bassup/core";
import { For, type JSX, Show } from "solid-js";
import type { HandsNow } from "./fingering.ts";
import { Heading } from "./Heading.tsx";
import { Icon, type IconName } from "./icons.tsx";
import { settings, t, tuning } from "./settings.ts";

/** Every exercise is played in this screen: what to do, where, and the neck. */
export function Stage(props: {
  class?: string | undefined;
  /** How far it goes. */
  left: JSX.Element;
  buttons: JSX.Element;
  panel: JSX.Element;
  side?: JSX.Element;
  neck: JSX.Element;
  footer: JSX.Element;
}) {
  return (
    <main class={`stage exercise ${props.class ?? ""}`}>
      <header>
        <div class="left">{props.left}</div>
        <div class="buttons">{props.buttons}</div>
      </header>
      <section class="prompt">
        {props.panel}
        {props.side}
        {props.neck}
      </section>
      <footer>{props.footer}</footer>
    </main>
  );
}

const HEIGHTS = [52, 62, 56, 40];
/** Beats in each bar. */
const BAR = 4;

/** A hand, as a bar for each finger. Those to use are filled. */
function Hand(props: { fingers: number; now: readonly number[]; name: string }) {
  return (
    <div
      class="hand"
      role="img"
      aria-label={props.now.length > 0 ? `${props.name}: ${props.now.join(", ")}` : props.name}
    >
      <div class="fingers" aria-hidden="true">
        <For each={HEIGHTS.slice(0, props.fingers)}>
          {(height, i) => (
            <span classList={{ on: props.now.includes(i() + 1) }} style={{ "--height": height }}>
              {i() + 1}
            </span>
          )}
        </For>
      </div>
      <small aria-hidden="true">{props.name}</small>
    </div>
  );
}

/** The pick, and where it goes. */
function Pick(props: { now: PluckFinger; name: string }) {
  return (
    <div class="hand" role="img" aria-label={`${props.name}: ${t().strokes[props.now]}`}>
      <svg
        class="pick"
        classList={{ up: props.now !== DOWN }}
        viewBox="0 0 60 64"
        aria-hidden="true"
      >
        <path d="M30 62C20 50 4 30 4 16C4 6 14 3 30 3S56 6 56 16C56 30 40 50 30 62Z" />
        <path class="way" d="M30 12v26m-10 -9l10 10l10 -10" />
      </svg>
      <small aria-hidden="true">{props.name}</small>
    </div>
  );
}

/** The string to play, and the fingers that make it comfortable. */
export function Where(props: {
  /** "3rd string: A", or "Major scale from G". */
  title: string;
  string: number | null | undefined;
  /** Undefined when the exercise is not about the hands. */
  hands?: HandsNow | undefined;
}) {
  const number = () =>
    props.string === null || props.string === undefined
      ? null
      : stringNumber(tuning(), props.string);
  /** The title only names the string, which is already there. */
  const isString = () => number() !== null && props.title.startsWith(t().string("", number() ?? 0));
  return (
    <div class="where">
      <p class="string-name" classList={{ "hidden-text": isString() }}>
        {props.title}
      </p>
      <Show when={number()}>
        {(now) => (
          <p class="ordinal" aria-hidden="true">
            <b>{t().ordinal(now())}</b> <span>{t().stringWord}</span>
          </p>
        )}
      </Show>
      <Show when={props.hands}>
        {(hands) => (
          <div class="hands">
            <Hand
              fingers={4}
              now={hands().chord ?? (hands().left ? [hands().left ?? 0] : [])}
              name={t().leftHand}
            />
            <Show
              when={settings.instrument === "guitar"}
              fallback={
                <Hand
                  fingers={2}
                  now={hands().right === null ? [] : [hands().right ?? 0]}
                  name={t().rightHand}
                />
              }
            >
              <Show when={hands().right}>
                {(stroke) => <Pick now={stroke()} name={t().rightHand} />}
              </Show>
            </Show>
          </div>
        )}
      </Show>
    </div>
  );
}

export type PanelState = "ask" | "right" | "wrong" | "calm";

/** The big box: red asks, white with a tick is right, and black is something to fix. */
export function Panel(props: {
  state: PanelState;
  text: string | number;
  /** Instead of the text, for what is seen. */
  children?: JSX.Element;
  icon?: IconName | undefined;
  /** What a glance does not tell. */
  note?: JSX.Element;
  /** The same, when only who listens to the screen needs it. */
  quiet?: string | undefined;
  live?: boolean;
}) {
  const icon = () => props.icon ?? (props.state === "right" ? "check" : undefined);
  return (
    <div class={`panel ${props.state}`} aria-live={props.live === false ? "off" : "polite"}>
      <div class="big">
        <Show when={!props.children} fallback={<h1 class="hidden-text">{props.text}</h1>}>
          <Heading text={props.text} />
        </Show>
        {props.children}
        <Show when={icon()}>{(name) => <Icon name={name()} />}</Show>
      </div>
      <p class="feedback" classList={{ "hidden-text": !props.note }}>
        <Show when={props.quiet}>
          <span class={props.note ? "hidden-text" : undefined}>{props.quiet}</span>
        </Show>
        {props.note}
      </p>
    </div>
  );
}

/** Cuts the way in pieces: done, the one that is on, and those left. */
export function Steps(props: {
  label: string;
  total: number;
  /** One for each piece that is over: whether it went well. */
  done: readonly boolean[];
}) {
  return (
    <div class="steps" role="img" aria-label={props.label} title={props.label}>
      <For each={Array.from({ length: props.total }, (_, i) => i)}>
        {(i) => (
          <span
            classList={{
              done: props.done[i] === true,
              failed: props.done[i] === false,
              now: i === props.done.length,
            }}
          />
        )}
      </For>
    </div>
  );
}

/** A short name for the big letters: "C (Do)" is read, and "C" is seen. */
export const shortName = (name: string) => name.replace(/ \(.*\)$/, "").replace(/^.*\//, "");

/** The beats before it starts. The big letters are for the note. */
export function Count(props: { beats: number; now: number }) {
  return (
    <span class="count-in" aria-hidden="true">
      <For each={Array.from({ length: props.beats }, (_, i) => i)}>
        {(i) => <b classList={{ on: i <= props.now }}>{i + 1}</b>}
      </For>
    </span>
  );
}

/** A bar with its beats and what goes between them: "1 y 2 y 3 y 4 y". It moves with the click. */
export function Beats(props: {
  /** Places in each beat. */
  parts: number;
  /** The place that is on, from the start of a bar. Null when nothing moves. */
  now: number | null;
}) {
  const places = () => Array.from({ length: BAR * props.parts }, (_, i) => i);
  const isOn = (place: number) =>
    props.now !== null &&
    place === ((props.now % (BAR * props.parts)) + BAR * props.parts) % (BAR * props.parts);
  return (
    <span class="beats" style={{ "--parts": props.parts }} aria-hidden="true">
      <For each={places()}>
        {(place) => {
          const within = place % props.parts;
          return within === 0 ? (
            <b classList={{ on: isOn(place) }}>{place / props.parts + 1}</b>
          ) : (
            <i classList={{ on: isOn(place) }}>{t().offbeats[props.parts]?.[within - 1] ?? "·"}</i>
          );
        }}
      </For>
    </span>
  );
}

/** The note that is on, and the one that comes right after it. */
export function Coming(props: { now: string; next: string }) {
  const [now, next] = [() => shortName(props.now), () => shortName(props.next)];
  return (
    <p
      class="instead"
      aria-hidden="true"
      style={{ "--letters": now().length + next().length + 1.5 }}
    >
      <span>{now()}</span>
      <Icon name="arrow" />
      <b>{next()}</b>
    </p>
  );
}

/** What was played, and what was asked instead when it can be told. */
export function Instead(props: { played: string; asked: string | null }) {
  const played = () => shortName(props.played);
  const asked = () => props.asked && shortName(props.asked);
  return (
    <p
      class="instead"
      aria-hidden="true"
      style={{ "--letters": played().length + (asked()?.length ?? 0) + 1.5 }}
    >
      <s>{played()}</s>
      <Show when={asked()}>
        {(name) => (
          <>
            <Icon name="arrow" />
            <b>{name()}</b>
          </>
        )}
      </Show>
    </p>
  );
}
