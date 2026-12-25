import { isDesktop, nativeDevices } from "@bassup/audio";
import { isNatural, stringNumber } from "@bassup/core";
import { createResource, For, Show } from "solid-js";
import { reconcile } from "solid-js/store";
import { Check, Choice } from "./fields.tsx";
import { LANGUAGES, type Language } from "./i18n.ts";
import { Icon, Segments } from "./icons.tsx";
import { noteName, openName } from "./names.ts";
import { Inner } from "./Shell.tsx";
import { A4, FRETS, setSettings, settings, t, tuning, ZONES } from "./settings.ts";
import { VersionInfo } from "./Update.tsx";
import { PlaysWith } from "./Welcome.tsx";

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

/** What almost nobody changes. */
export function Options(props: {
  onTrials: () => void;
  onLicenses: () => void;
  onBack: () => void;
}) {
  const [devices] = createResource(inputDevices, { initialValue: [] });
  const strings = () =>
    tuning()
      .strings.map(
        (note, string) =>
          [string, `${stringNumber(tuning(), string)} · ${openName(note)}`] as const,
      )
      .toReversed();
  const notes = () =>
    Array.from({ length: 12 }, (_, note) => note)
      .filter((note) => settings.accidentals || isNatural(note))
      .map((note) => [note, noteName(note)] as const);
  return (
    <Inner class="options" title={t().more} onBack={props.onBack}>
      <form onSubmit={(event) => event.preventDefault()}>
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
            label={t().soundInput}
            value={settings.deviceId}
            options={[["", t().systemDefault], ...devices()]}
            onChange={(id) => setSettings("deviceId", id)}
          />
        </Show>
        <Show when={settings.instrument === "bass"} fallback={<PlaysWith />}>
          <Segments
            label={t().goingDown}
            shown
            value={settings.rakes ? "rake" : "alternate"}
            options={[
              ["rake", t().goesDown.rake],
              ["alternate", t().goesDown.alternate],
            ]}
            onChange={(how) => setSettings("rakes", how === "rake")}
          />
        </Show>
        <Show when={Object.keys(settings.habits).length > 0}>
          <button type="button" onClick={() => setSettings("habits", reconcile({}))}>
            {t().forgetFingers}
          </button>
        </Show>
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
        <Choice
          label={t().language}
          value={settings.language}
          options={Object.entries(LANGUAGES) as [Language, string][]}
          onChange={(language) => setSettings("language", language)}
        />
      </form>
      <button type="button" class="wide" onClick={props.onTrials}>
        <Icon name="flask" />
        {t().trials}
      </button>
      <VersionInfo />
      <button type="button" class="plain" onClick={props.onLicenses}>
        {t().licenses}
      </button>
    </Inner>
  );
}
