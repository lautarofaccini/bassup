import { INSTRUMENTS, type InstrumentKind } from "@bassup/core";
import { For, Show } from "solid-js";
import { Icon } from "./icons.tsx";
import { settings, t } from "./settings.ts";

/** Those that are still being tried. */
const BETA: ReadonlySet<InstrumentKind> = new Set(["guitar"]);

/** Lying down, with the neck out of the picture. The strings go over everything. */
const ART: Record<
  InstrumentKind,
  { body: string; hole: string; neck: readonly [number, number]; strings: readonly number[] }
> = {
  bass: {
    body: "M-10 24C8 12 34 12 52 26C62 34 72 34 82 24C92 12 116 6 122 18C126 28 110 36 106 48V72C110 80 124 86 118 98C112 108 92 104 80 94C70 86 62 88 50 96C32 108 8 106-10 96Z",
    hole: "M58 42h10v36h-10zM76 42h10v36h-10zM22 44h12v32h-12z",
    neck: [102, 11],
    strings: [2, 2.8, 3.6, 4.6],
  },
  guitar: {
    body: "M-10 14C18-4 50 8 62 26C70 36 78 34 88 24C104 10 130 20 130 44V76C130 100 104 110 88 96C78 86 70 84 62 94C50 112 18 124-10 106Z",
    hole: "M76 60a17 17 0 1 0 34 0a17 17 0 1 0-34 0M26 42h7v36h-7z",
    neck: [126, 13],
    strings: [1, 1.2, 1.5, 1.9, 2.4, 3],
  },
};
const MIDDLE = 60;
const WIDTH = 220;
const FRETS = [0.16, 0.34, 0.54, 0.77];

function Art(props: { kind: InstrumentKind }) {
  const art = () => ART[props.kind];
  const y = (i: number) => {
    const [, half] = art().neck;
    const { length } = art().strings;
    return MIDDLE - half + 3 + (i * (2 * half - 6)) / (length - 1);
  };
  return (
    <svg viewBox={`0 0 ${WIDTH} 120`} preserveAspectRatio="xMinYMid slice" aria-hidden="true">
      <path class="body-shape" d={art().body} />
      <path class="hole" d={art().hole} />
      <rect
        class="fretboard"
        x={art().neck[0]}
        y={MIDDLE - art().neck[1]}
        width={WIDTH - art().neck[0] + 4}
        height={2 * art().neck[1]}
      />
      <For each={FRETS}>
        {(at) => {
          const x = () => art().neck[0] + at * (WIDTH - art().neck[0]);
          return (
            <line
              x1={x()}
              x2={x()}
              y1={MIDDLE - art().neck[1]}
              y2={MIDDLE + art().neck[1]}
              stroke-width="2"
            />
          );
        }}
      </For>
      <For each={art().strings}>
        {(width, i) => <line x1="28" x2={WIDTH} y1={y(i())} y2={y(i())} stroke-width={width} />}
      </For>
    </svg>
  );
}

export function BetaTag(props: { kind: InstrumentKind }) {
  return (
    <Show when={BETA.has(props.kind)}>
      <small class="beta">Beta</small>
    </Show>
  );
}

/** What to learn, like the courses of a school. */
export function InstrumentCards(props: { onChoose: (kind: InstrumentKind) => void }) {
  return (
    <fieldset class="instruments">
      <legend class="hidden-text">{t().whichInstrument}</legend>
      <For each={INSTRUMENTS}>
        {(kind) => (
          <button
            type="button"
            aria-pressed={settings.instrument === kind}
            onClick={() => props.onChoose(kind)}
          >
            <Art kind={kind} />
            <span>
              {t().instruments[kind]}
              <BetaTag kind={kind} />
            </span>
          </button>
        )}
      </For>
    </fieldset>
  );
}

/** Always in sight: what is being learned, and the way to the other one. */
export function InstrumentButton(props: { onChoose: (kind: InstrumentKind) => void }) {
  let dialog: HTMLDialogElement | undefined;
  return (
    <>
      <button
        type="button"
        class="state instrument"
        aria-label={`${t().changeInstrument}: ${t().instruments[settings.instrument]}`}
        title={t().changeInstrument}
        onClick={() => dialog?.showModal()}
      >
        <Icon name={settings.instrument} />
      </button>
      <dialog ref={dialog} class="choose-instrument" aria-label={t().whichInstrument}>
        <h2>{t().whichInstrument}</h2>
        <InstrumentCards
          onChoose={(kind) => {
            dialog?.close();
            if (kind !== settings.instrument) props.onChoose(kind);
          }}
        />
        <button type="button" onClick={() => dialog?.close()}>
          {t().close}
        </button>
      </dialog>
    </>
  );
}
