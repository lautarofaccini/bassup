import type { Exercise } from "@bassup/content";
import { exerciseLibrary, MODULES } from "@bassup/content";
import { For, onMount, Show } from "solid-js";
import { HelpButton } from "./Help.tsx";
import { goalsOf, isPlayable, pendingDisciplines, recentScore, week } from "./plan.ts";
import { refresh, status, training } from "./progress.ts";
import { Check, TuningChoice } from "./Setup.tsx";
import { MINUTES, setSettings, settings, t } from "./settings.ts";
import { UpdateButton } from "./Update.tsx";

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
  onAssess: () => void;
  onGo: (
    screen: "levels" | "free" | "improvise" | "songs" | "progress" | "settings" | "trials",
  ) => void;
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
      <UpdateButton />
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
        <Show when={settings.listens}>
          <Check
            label={t().withCamera}
            checked={settings.camera}
            onChange={(on) => setSettings("camera", on)}
          />
          <Show when={settings.camera}>
            <small>{t().withCameraHint}</small>
          </Show>
        </Show>
      </section>
      <Show when={status() === "ready" && pendingDisciplines(training()).length > 0}>
        <div class="actions">
          <button type="button" onClick={() => props.onAssess()}>
            {training().journey.assessed.length > 0 ? t().keepFinding : t().findLevel}
          </button>
          <small>{t().findLevelHint}</small>
        </div>
      </Show>
      <TuningChoice />
      <nav class="module">
        <button type="button" onClick={() => props.onGo("levels")}>
          {t().path}
        </button>
        <button type="button" onClick={() => props.onGo("free")}>
          {t().free}
        </button>
        <button type="button" onClick={() => props.onGo("improvise")}>
          {t().improvise}
        </button>
        <button type="button" onClick={() => props.onGo("songs")}>
          {t().songs}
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
