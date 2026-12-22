import { isDesktop, nativeDevices } from "@bassup/audio";
import { type Exercise, exerciseLibrary, MODULES, tuningLibrary } from "@bassup/content";
import {
  hasSteps,
  isNatural,
  NOTATIONS,
  type Notation,
  type Note,
  parseNote,
  pitchClassName,
  pitchClassOf,
  stringNumber,
  suggestExercise,
  writeName,
} from "@bassup/core";
import { createResource, For, type JSX, Show } from "solid-js";
import { LANGUAGES, type Language } from "./i18n.ts";
import { history, status } from "./progress.ts";
import {
  A4,
  CUSTOM,
  FRETS,
  instrument,
  neckOptions,
  setCustomTuning,
  setSettings,
  settings,
  t,
  tuning,
  ZONES,
} from "./settings.ts";
import { update, updateReady } from "./update.ts";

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

const LOWEST = 21;
const HIGHEST = 55;
/** Longest jump between two strings. */
const JUMP = 12;
const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const noteAt = (midi: number): Note | null =>
  parseNote(`${NAMES[pitchClassOf(midi)]}${Math.floor(midi / 12) - 1}`);

/** Each string has to be higher than the one before. */
function CustomTuning() {
  const strings = () => tuning().strings;
  const change = (midi: readonly number[]) => {
    const rising: number[] = [];
    for (const each of midi) rising.push(Math.max(each, (rising.at(-1) ?? 0) + 1));
    const notes = rising.flatMap((each) => noteAt(each) ?? []);
    if (notes.length === midi.length) setCustomTuning(notes);
  };
  const midi = () => strings().map((note) => note.midi);
  const resize = (count: number) => {
    const all = midi();
    // A fifth string is usually lower, and a sixth one higher.
    while (all.length < count) {
      if (all.length === 4 && (all[0] ?? 0) - 5 >= LOWEST) all.unshift((all[0] ?? 0) - 5);
      else all.push((all.at(-1) ?? 0) + 5);
    }
    if (all.length > count && all.length === 6) all.pop();
    while (all.length > count) all.shift();
    change(all);
  };
  const options = (string: number) => {
    const from = string === 0 ? LOWEST : (midi()[string - 1] ?? 0) + 1;
    const to = string === 0 ? LOWEST + 24 : Math.min(HIGHEST, from + JUMP - 1);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i).map((each) => {
      const { letter = "", accidental = "", octave = "" } = noteAt(each) ?? {};
      return [each, writeName(letter + accidental, settings.notation) + octave] as const;
    });
  };
  return (
    <>
      <Choice
        label={t().stringCount}
        value={strings().length}
        options={[4, 5, 6].map((count) => [count, String(count)] as const)}
        onChange={resize}
      />
      <For
        each={strings()
          .map((_, string) => string)
          .toReversed()}
      >
        {(string) => (
          <Choice
            label={t().stringLabel(stringNumber(tuning(), string))}
            value={midi()[string] ?? 0}
            options={options(string)}
            onChange={(to) => change(midi().map((each, i) => (i === string ? to : each)))}
          />
        )}
      </For>
    </>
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
  onTune: () => void;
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
      <Show when={updateReady()}>
        <button type="button" onClick={update}>
          {t().update}
        </button>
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
      <button type="button" onClick={() => props.onTune()}>
        {t().tuner}
      </button>
      <button type="button" disabled={status() !== "ready"} onClick={() => props.onProgress()}>
        {t().progress}
      </button>
      <form onSubmit={(event) => event.preventDefault()}>
        <Choice
          label={t().tuning}
          value={settings.tuningId}
          options={[...tunings(), [CUSTOM, t().customTuning]]}
          onChange={(id) =>
            id === CUSTOM
              ? setCustomTuning(tuning().strings)
              : setSettings({ tuningId: id, skippedStrings: [] })
          }
        />
        <Show when={settings.tuningId === CUSTOM}>
          <CustomTuning />
        </Show>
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
        <details>
          <summary>{t().more}</summary>
          <Check
            label={t().sounds}
            checked={settings.sounds}
            onChange={(on) => setSettings("sounds", on)}
          />
          <Check
            label={t().voice}
            checked={settings.voice}
            onChange={(on) => setSettings("voice", on)}
          />
          <Check
            label={t().click}
            checked={settings.click}
            onChange={(on) => setSettings("click", on)}
          />
          <Check
            label={t().bassControl}
            checked={settings.bassControl}
            onChange={(on) => setSettings("bassControl", on)}
          />
          <Show when={settings.bassControl}>
            <small>{t().gestures}</small>
          </Show>
          <Choice
            label={t().notation}
            value={settings.notation}
            options={NOTATIONS.map((each: Notation) => [each, t().notations[each]] as const)}
            onChange={(notation) => setSettings("notation", notation)}
          />
          <Choice
            label={t().a4}
            value={settings.a4Hz}
            options={A4.map((hz) => [hz, `${hz} Hz`] as const)}
            onChange={(a4Hz) => setSettings("a4Hz", a4Hz)}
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
        </details>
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
