import type { InstrumentKind } from "@bassup/core";
import { For, onMount, Show } from "solid-js";
import { DownloadOffer } from "./Download.tsx";
import { Icon, Segments } from "./icons.tsx";
import { goalsOf, week } from "./plan.ts";
import { refresh, status, training } from "./progress.ts";
import { type Moves, PlaceScreen, Status } from "./Shell.tsx";
import { MINUTES, setSettings, settings, t } from "./settings.ts";
import { UpdateButton } from "./Update.tsx";

const dayName = (date: Date, weekday: "narrow" | "long") =>
  date.toLocaleDateString(settings.language === "es" ? "es-419" : "en", {
    weekday,
    timeZone: "UTC",
  });

/** The body of each instrument and its strings over it: where, and how thick. */
const BODIES: Record<
  InstrumentKind,
  { hole: number; lines: readonly (readonly [number, number])[] }
> = {
  bass: {
    hole: 36,
    lines: [
      [176, 2],
      [193, 4],
      [211, 6],
      [231, 9],
    ],
  },
  guitar: {
    hole: 50,
    lines: [
      [176, 1.5],
      [187, 2],
      [198, 2.7],
      [210, 3.6],
      [222, 4.8],
      [235, 6],
    ],
  },
};

function Hero(props: Moves) {
  const body = () => BODIES[settings.instrument];
  const days = () => week(training()).streak;
  return (
    <header class="hero">
      <svg viewBox="0 0 390 268" aria-hidden="true">
        <Show when={settings.instrument === "guitar"}>
          <circle class="body-shape" cx="196" cy="230" r="80" />
        </Show>
        <circle class="body-shape" cx="318" cy="222" r="112" />
        <circle class="hole" cx="318" cy="222" r={body().hole} />
        <For each={body().lines}>
          {([y, width]) => <line x1="-4000" x2="4000" y1={y} y2={y} stroke-width={width} />}
        </For>
      </svg>
      <div class="bar">
        <strong>Bassup</strong>
        <Status {...props} />
      </div>
      <h1 aria-label={t().streakDays(days())}>
        {days()}
        <span>{t().daysInARow(days())}</span>
      </h1>
    </header>
  );
}

/** What today is about, and how long it takes. */
export function Home(
  props: Moves & {
    error: string | null;
    /** Goes on without a microphone after an error with it. */
    onFollow: (() => void) | undefined;
    onStart: () => void;
  },
) {
  onMount(() => void refresh().catch(console.warn));
  const goals = () => goalsOf(training());
  const next = () => goals().findIndex(({ done }) => !done);
  return (
    <PlaceScreen
      at="today"
      onGo={props.onGo}
      onTune={props.onTune}
      onInstrument={props.onInstrument}
      hero={<Hero {...props} />}
    >
      <Show when={props.error}>
        <p class="error" role="alert">
          {props.error}
        </p>
        <Show when={props.onFollow}>
          <button type="button" onClick={() => props.onFollow?.()}>
            {t().withoutMicrophone}
          </button>
        </Show>
      </Show>
      <UpdateButton />
      <DownloadOffer />
      <Show when={status() === "busy"}>
        <p class="error">{t().busy}</p>
      </Show>
      <Show when={status() === "failed"}>
        <p class="error">{t().notSaved}</p>
      </Show>
      <ol class="week">
        <For each={week(training()).days}>
          {({ date, practised }, i) => {
            const name = `${dayName(date, "long")}: ${practised ? t().practised : t().notPractised}`;
            return (
              <li classList={{ done: practised, now: i() === 6 }} title={name}>
                <span class="hidden-text">{name}</span>
                <span aria-hidden="true">{dayName(date, "narrow")}</span>
              </li>
            );
          }}
        </For>
      </ol>
      <ol class="goals" aria-label={t().goals}>
        <For each={goals()}>
          {({ exercise, done, bySong }, i) => (
            <li classList={{ done, now: i() === next() }}>
              <span class="mark" role="img" aria-label={done ? t().done : t().pending}>
                <Show when={done || i() === next()}>
                  <Icon name={done ? "check" : "start"} />
                </Show>
              </span>
              <p>{bySong ? t().songGoal : (exercise?.name[settings.language] ?? t().freeGoal)}</p>
            </li>
          )}
        </For>
      </ol>
      <div class="actions">
        <Segments
          label={t().howLong}
          value={settings.minutes}
          options={[
            ...MINUTES.map((each) => [each, String(each), t().minutes(each)] as const),
            [null, "∞", t().noLimit] as const,
          ]}
          onChange={(minutes) => setSettings("minutes", minutes)}
        />
        <button
          type="button"
          class="primary huge"
          aria-label={`${t().start}: ${settings.minutes === null ? t().noLimit : t().minutes(settings.minutes)}`}
          disabled={status() === "opening" || goals().length === 0}
          onClick={() => props.onStart()}
        >
          <Icon name="start" />
          {settings.minutes === null ? "∞" : t().minutes(settings.minutes)}
        </button>
      </div>
    </PlaceScreen>
  );
}
