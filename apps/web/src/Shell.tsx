import type { InstrumentKind } from "@bassup/core";
import { For, type JSX, onMount, Show } from "solid-js";
import { isCalibrated } from "./calibration.ts";
import { InstrumentButton } from "./Instruments.tsx";
import { Icon, IconButton, type IconName } from "./icons.tsx";
import { settings, t } from "./settings.ts";

/** Everything is in one of these. */
export const PLACES = ["today", "path", "play", "gear"] as const;
export type PlaceName = (typeof PLACES)[number];

export interface Moves {
  onGo: (place: PlaceName) => void;
  onTune: () => void;
  onInstrument: (kind: InstrumentKind) => void;
}

/** The tuner, and whether the microphone and the camera are ready. */
export function Status(props: Moves) {
  const state = (icon: IconName, name: string, on: boolean, isReady: boolean, ready: string) => {
    const text = () => (on ? (isReady ? ready : t().notCalibrated) : t().isOff);
    return (
      <button
        type="button"
        class="state"
        classList={{ off: !on, ready: on && isReady }}
        aria-label={`${name}: ${text()}`}
        title={`${name}: ${text()}`}
        onClick={() => props.onGo("gear")}
      >
        <Icon name={icon} />
      </button>
    );
  };
  return (
    <div class="status-icons">
      <InstrumentButton onChoose={props.onInstrument} />
      <IconButton icon="fork" class="state" label={t().tuner} onClick={props.onTune} />
      {state("mic", t().microphone, settings.listens, isCalibrated(), t().isReady)}
      <Show when={settings.listens}>
        {state("camera", t().camera, settings.camera, true, t().isOn)}
      </Show>
    </div>
  );
}

/** One of the four places, with the way to the other three always in the same spot. */
export function PlaceScreen(
  props: Moves & {
    at: PlaceName;
    /** Instead of the usual title. */
    hero?: JSX.Element;
    children: JSX.Element;
  },
) {
  onMount(() => window.scrollTo(0, 0));
  return (
    <>
      <main class={`place ${props.at}`}>
        <Show
          when={props.hero}
          fallback={
            <header class="title">
              <h1>{t().places[props.at]}</h1>
              <Status onGo={props.onGo} onTune={props.onTune} onInstrument={props.onInstrument} />
            </header>
          }
        >
          {props.hero}
        </Show>
        <div class="body">{props.children}</div>
      </main>
      <nav class="places">
        <For each={PLACES}>
          {(place) => (
            <button
              type="button"
              aria-label={t().places[place]}
              aria-current={props.at === place ? "page" : undefined}
              onClick={() => props.onGo(place)}
            >
              <Icon name={place} />
              <span>{t().places[place]}</span>
            </button>
          )}
        </For>
      </nav>
    </>
  );
}

/** A screen inside a place: its name, and the way back. */
export function Inner(props: {
  title: string;
  onBack: () => void;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <main class={`setup ${props.class ?? ""}`}>
      <header class="inner">
        <IconButton icon="back" label={t().back} onClick={props.onBack} />
        <h1>{props.title}</h1>
      </header>
      {props.children}
    </main>
  );
}
