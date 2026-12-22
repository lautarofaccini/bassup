import { isDesktop, nativeDevices } from "@bassup/audio";
import { type Exercise, exerciseLibrary, MODULES, tuningLibrary } from "@bassup/content";
import {
  hasSteps,
  isNatural,
  NOTATIONS,
  type Notation,
  pitchClassName,
  stringNumber,
  suggestExercise,
  writeName,
} from "@bassup/core";
import { createResource, For, type JSX, Show } from "solid-js";
import { LANGUAGES, type Language } from "./i18n.ts";
import { history, status } from "./progress.ts";
import {
  FRETS,
  instrument,
  neckOptions,
  setSettings,
  settings,
  t,
  tuning,
  ZONES,
} from "./settings.ts";

export function Choice<T extends string | number>(props: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <label>
      {props.label}
      <select
        onChange={(event) => {
          const chosen = props.options[event.currentTarget.selectedIndex];
          if (chosen) props.onChange(chosen[0]);
        }}
      >
        <For each={props.options}>
          {([value, text]) => (
            <option value={value} selected={value === props.value}>
              {text}
            </option>
          )}
        </For>
      </select>
    </label>
  );
}

function Check(props: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label class="check">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
      {props.label}
    </label>
  );
}

/** Turns each one on or off. Keeps the ones that are off. */
function Toggles(props: {
  label: string;
  options: readonly (readonly [number, string])[];
  skipped: readonly number[];
  onChange: (skipped: number[]) => void;
}) {
  const isOff = (value: number) => props.skipped.includes(value);
  return (
    <fieldset class="toggles">
      <legend>{props.label}</legend>
      <For each={props.options}>
        {([value, text]) => (
          <button
            type="button"
            aria-pressed={!isOff(value)}
            onClick={() =>
              props.onChange(
                isOff(value)
                  ? props.skipped.filter((each) => each !== value)
                  : [...props.skipped, value],
              )
            }
          >
            {text}
          </button>
        )}
      </For>
    </fieldset>
  );
}

/** Names are only known after the permission was given once. */
async function inputDevices(): Promise<[string, string][]> {
  if (isDesktop()) return (await nativeDevices()).map(({ id, name }) => [id, name]);
  const all = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return all
    .filter((d) => d.kind === "audioinput" && d.label && d.deviceId !== "default")
    .filter((d) => d.deviceId !== "communications")
    .map((d) => [d.deviceId, d.label]);
}

export function Setup(props: {
  error: string | null;
  onPractice: (exercise: Exercise) => void;
  onTest: () => void;
  onProgress: () => void;
}): JSX.Element {
  const [devices] = createResource(inputDevices, { initialValue: [] });
  const tunings = () =>
    tuningLibrary.map(({ id, name, strings }) => {
      const notes = strings.map((note) => writeName(note.letter + note.accidental, "american"));
      return [id, `${name[settings.language]}: ${notes.join(" ")}`] as const;
    });
  const strings = () =>
    tuning()
      .strings.map(({ letter, accidental }, string) => {
        const name = writeName(letter + accidental, settings.notation);
        return [string, `${stringNumber(tuning(), string)} · ${name}`] as const;
      })
      .toReversed();
  const notes = () =>
    Array.from({ length: 12 }, (_, note) => note)
      .filter((note) => settings.accidentals || isNatural(note))
      .map((note) => [note, pitchClassName(note, settings.notation)] as const);
  const ready = (exercise: Exercise) => hasSteps(exercise, instrument(), tuning(), neckOptions());
  const suggested = () => suggestExercise(exerciseLibrary.filter(ready), history(), Date.now());
  const recent = ({ id }: Exercise) => {
    const past = history().find(({ exerciseId }) => exerciseId === id);
    return past && Math.round((100 * past.right) / past.asked);
  };
  return (
    <main class="setup">
      <h1>Bassup</h1>
      <p>{t().tagline}</p>
      <Show when={props.error}>
        <p class="error" role="alert">
          {props.error}
        </p>
      </Show>
      <Show when={status() === "busy"}>
        <p class="error">{t().busy}</p>
      </Show>
      <Show when={status() === "failed"}>
        <p class="error">{t().notSaved}</p>
      </Show>
      <Show when={suggested()}>
        {(exercise) => (
          <section class="suggested">
            <h2>{t().suggested}</h2>
            <button
              type="button"
              class="primary"
              disabled={status() === "opening"}
              onClick={() => props.onPractice(exercise())}
            >
              {status() === "opening" ? "\u00a0" : exercise().name[settings.language]}
            </button>
          </section>
        )}
      </Show>
      <For each={MODULES}>
        {(module) => (
          <section class="module">
            <h2>{t().modules[module]}</h2>
            <For each={exerciseLibrary.filter((each) => each.module === module)}>
              {(exercise) => (
                <button
                  type="button"
                  disabled={!ready(exercise)}
                  onClick={() => props.onPractice(exercise)}
                >
                  {exercise.name[settings.language]}
                  <Show when={recent(exercise) !== undefined}>
                    {" "}
                    <small>{recent(exercise)} %</small>
                  </Show>
                </button>
              )}
            </For>
          </section>
        )}
      </For>
      <button type="button" disabled={status() !== "ready"} onClick={() => props.onProgress()}>
        {t().progress}
      </button>
      <form onSubmit={(event) => event.preventDefault()}>
        <Choice
          label={t().tuning}
          value={settings.tuningId}
          options={tunings()}
          onChange={(id) => setSettings({ tuningId: id, skippedStrings: [] })}
        />
        <Toggles
          label={t().strings}
          options={strings()}
          skipped={settings.skippedStrings}
          onChange={(skipped) => setSettings("skippedStrings", skipped)}
        />
        <Toggles
          label={t().notes}
          options={notes()}
          skipped={settings.skippedNotes}
          onChange={(skipped) => setSettings("skippedNotes", skipped)}
        />
        <Choice
          label={t().zone}
          value={settings.zone}
          options={ZONES.map((fret) => [fret, String(fret)] as const)}
          onChange={(zone) => setSettings("zone", zone)}
        />
        <Check
          label={t().accidentals}
          checked={settings.accidentals}
          onChange={(on) => setSettings("accidentals", on)}
        />
        <Show when={devices().length > 0}>
          <Choice
            label={t().microphone}
            value={settings.deviceId}
            options={[["", t().systemDefault], ...devices()]}
            onChange={(id) => setSettings("deviceId", id)}
          />
        </Show>
        <Choice
          label={t().notation}
          value={settings.notation}
          options={NOTATIONS.map((each: Notation) => [each, t().notations[each]] as const)}
          onChange={(notation) => setSettings("notation", notation)}
        />
        <Choice
          label={t().frets}
          value={settings.frets}
          options={FRETS.map((frets) => [frets, String(frets)] as const)}
          onChange={(frets) => setSettings("frets", frets)}
        />
        <Check
          label={t().leftHanded}
          checked={settings.leftHanded}
          onChange={(on) => setSettings("leftHanded", on)}
        />
        <Choice
          label={t().language}
          value={settings.language}
          options={Object.entries(LANGUAGES) as [Language, string][]}
          onChange={(language) => setSettings("language", language)}
        />
      </form>
      <div class="actions">
        <button type="button" onClick={() => props.onTest()}>
          {t().ampTest}
        </button>
        <small>{t().ampTestHint}</small>
      </div>
    </main>
  );
}
