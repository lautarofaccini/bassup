import type { Exercise } from "@bassup/content";
import { exerciseLibrary, learningPath, MODULES } from "@bassup/content";
import { For, onMount, Show } from "solid-js";
import { HelpButton } from "./Help.tsx";
import {
  exerciseOf,
  goalsOf,
  isPlayable,
  passedIds,
  readPath,
  recentScore,
  type Unit,
  week,
} from "./plan.ts";
import { history, refresh, status, training } from "./progress.ts";
import { testOf } from "./Session.tsx";
import { Check, TuningChoice } from "./Setup.tsx";
import { MINUTES, setSettings, settings, t } from "./settings.ts";
import { update, updateState } from "./update.ts";

function Week() {
  const now = () => week(training());
  const letter = (date: Date) =>
    date.toLocaleDateString(settings.language === "es" ? "es-419" : "en", {
      weekday: "narrow",
      timeZone: "UTC",
    });
  const name = (date: Date) =>
    date.toLocaleDateString(settings.language === "es" ? "es-419" : "en", {
      weekday: "long",
      timeZone: "UTC",
    });
  return (
    <div class="week">
      <strong>{t().streakDays(now().streak)}</strong>
      <ol>
        <For each={now().days}>
          {({ date, practised }) => (
            <li
              class={practised ? "known" : "none"}
              title={`${name(date)}: ${practised ? t().practised : t().notPractised}`}
            >
              {letter(date)}
            </li>
          )}
        </For>
      </ol>
    </div>
  );
}

/** The practice of today. Everything else is one step away. */
export function Home(props: {
  error: string | null;
  /** Goes on without a microphone after an error with it. */
  onFollow: (() => void) | undefined;
  onStart: () => void;
  onGo: (screen: "path" | "free" | "progress" | "settings" | "trials") => void;
  onTune: () => void;
}) {
  onMount(() => void refresh().catch(console.warn));
  const goals = () => goalsOf(training());
  const times = () => [
    ...MINUTES.map((each) => [each, t().minutes(each)] as const),
    [null, t().noLimit] as const,
  ];
  return (
    <main class="setup">
      <h1>Bassup</h1>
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
      <Show when={["ready", "installing", "failed"].includes(updateState())}>
        <button type="button" disabled={updateState() === "installing"} onClick={update}>
          {updateState() === "installing" ? t().updating : t().update}
        </button>
      </Show>
      <Show when={updateState() === "failed"}>
        <p class="error" role="alert">
          {t().updateFailed}
        </p>
      </Show>
      <Show when={status() === "busy"}>
        <p class="error">{t().busy}</p>
      </Show>
      <Show when={status() === "failed"}>
        <p class="error">{t().notSaved}</p>
      </Show>
      <Week />
      <section class="today">
        <h2>{t().goals}</h2>
        <ol class="list goals">
          <For each={goals()}>
            {({ exercise, done }) => (
              <li classList={{ done }}>
                <span role="img" aria-label={done ? t().done : t().pending}>
                  {done ? "✓" : "○"}
                </span>
                {exercise.name[settings.language]}
                <small>{t().modules[exercise.module]}</small>
              </li>
            )}
          </For>
        </ol>
        <fieldset class="toggles">
          <legend>{t().howLong}</legend>
          <For each={times()}>
            {([minutes, text]) => (
              <button
                type="button"
                aria-pressed={settings.minutes === minutes}
                onClick={() => setSettings("minutes", minutes)}
              >
                {text}
              </button>
            )}
          </For>
        </fieldset>
        <button
          type="button"
          class="primary"
          disabled={status() === "opening" || goals().length === 0}
          onClick={() => props.onStart()}
        >
          {t().start}
        </button>
        <Check
          label={t().withoutMicrophone}
          checked={!settings.listens}
          onChange={(on) => setSettings("listens", !on)}
        />
        <Show when={status() === "ready" && history().length === 0}>
          <button type="button" onClick={() => props.onGo("path")}>
            {t().findLevel}
          </button>
        </Show>
      </section>
      <TuningChoice />
      <nav class="module">
        <button type="button" onClick={() => props.onGo("path")}>
          {t().path}
        </button>
        <button type="button" onClick={() => props.onGo("free")}>
          {t().free}
        </button>
        <button type="button" onClick={() => props.onTune()}>
          {t().tuner}
        </button>
        <button
          type="button"
          disabled={status() !== "ready"}
          onClick={() => props.onGo("progress")}
        >
          {t().progress}
        </button>
        <button type="button" onClick={() => props.onGo("settings")}>
          {t().settings}
        </button>
        <button type="button" onClick={() => props.onGo("trials")}>
          {t().trials}
        </button>
      </nav>
    </main>
  );
}

/** Any exercise, for as long as the player wants. */
export function Free(props: { onPractice: (exercise: Exercise) => void; onBack: () => void }) {
  return (
    <main class="setup">
      <h1>{t().free}</h1>
      <p>{t().freeHint}</p>
      <For each={MODULES}>
        {(module) => (
          <section class="module">
            <h2>{t().modules[module]}</h2>
            <For each={exerciseLibrary.filter((each) => each.module === module)}>
              {(exercise) => (
                <div class="choice">
                  <button
                    type="button"
                    disabled={status() === "opening" || !isPlayable(exercise)}
                    onClick={() => props.onPractice(exercise)}
                  >
                    {exercise.name[settings.language]}
                    <Show when={recentScore(exercise) !== undefined}>
                      {" "}
                      <small>{recentScore(exercise)} %</small>
                    </Show>
                  </button>
                  <HelpButton exercise={exercise} />
                </div>
              )}
            </For>
          </section>
        )}
      </For>
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}

export function Path(props: { onTest: (unit: Unit) => void; onBack: () => void }) {
  const passed = () => passedIds(training());
  const path = () => readPath(passed());
  return (
    <main class="setup">
      <h1>{t().path}</h1>
      <p>{t().pathHint}</p>
      <ol class="path">
        <For each={learningPath}>
          {(unit, i) => {
            const state = () => path().states[i()] ?? "locked";
            return (
              <li class={state()}>
                <h2>
                  {i() + 1}. {unit.name[settings.language]}
                </h2>
                <small>{t().unitStates[state()]}</small>
                <ul class="list">
                  <For each={unit.exercises}>
                    {(id) => (
                      <li classList={{ done: passed().has(id) }}>
                        <span role="img" aria-label={passed().has(id) ? t().done : t().pending}>
                          {passed().has(id) ? "✓" : "○"}
                        </span>
                        {exerciseOf(id)?.name[settings.language]}
                      </li>
                    )}
                  </For>
                </ul>
                <Show when={state() !== "done" && settings.listens && testOf(unit).length > 0}>
                  <button
                    type="button"
                    disabled={status() !== "ready"}
                    onClick={() => props.onTest(unit)}
                  >
                    {t().takeTest}
                  </button>
                </Show>
              </li>
            );
          }}
        </For>
      </ol>
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}
