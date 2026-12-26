import { isNatural, stringNumber } from "@bassup/core";
import { For, Show } from "solid-js";
import { reconcile } from "solid-js/store";
import { Check, Choice, Named, Way } from "./fields.tsx";
import { LANGUAGES, type Language } from "./i18n.ts";
import { Segments } from "./icons.tsx";
import { noteName, openName } from "./names.ts";
import { Inner } from "./Shell.tsx";
import { A4, FRETS, setSettings, settings, t, tuning, ZONES } from "./settings.ts";
import { VersionInfo } from "./Update.tsx";
import { PlaysWith } from "./Welcome.tsx";

/** Turns each one on or off. Keeps the ones that are off. */
function Toggles(props: {
  label: string;
  hint: string;
  options: readonly (readonly [number, string])[];
  skipped: readonly number[];
  onChange: (skipped: number[]) => void;
}) {
  const isOff = (value: number) => props.skipped.includes(value);
  return (
    <fieldset class="toggles">
      <legend>
        <Named name={props.label} hint={props.hint} />
      </legend>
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

/** What almost nobody changes. */
export function Options(props: {
  onTrials: () => void;
  onLicenses: () => void;
  onBack: () => void;
}) {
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
        <section>
          <h2>{t().whatToPractise}</h2>
          <Toggles
            label={t().strings}
            hint={t().hints.strings}
            options={strings()}
            skipped={settings.skippedStrings}
            onChange={(skipped) => setSettings("skippedStrings", skipped)}
          />
          <Toggles
            label={t().notes}
            hint={t().hints.notes}
            options={notes()}
            skipped={settings.skippedNotes}
            onChange={(skipped) => setSettings("skippedNotes", skipped)}
          />
          <div class="pair">
            {" "}
            <Check
              label={t().accidentals}
              hint={t().hints.accidentals}
              checked={settings.accidentals}
              onChange={(on) => setSettings("accidentals", on)}
            />
            <Choice
              label={t().zone}
              hint={t().hints.zone}
              value={settings.zone}
              options={ZONES.map((fret) => [fret, String(fret)] as const)}
              onChange={(zone) => setSettings("zone", zone)}
            />
          </div>
        </section>
        <section>
          <h2>{t().yourInstrument[settings.instrument]}</h2>
          <div class="pair">
            <Choice
              label={t().frets}
              hint={t().hints.frets}
              value={settings.frets}
              options={FRETS.map((frets) => [frets, String(frets)] as const)}
              onChange={(frets) => setSettings("frets", frets)}
            />
            <Choice
              label={t().a4}
              hint={t().hints.a4}
              value={settings.a4Hz}
              options={A4.map((hz) => [hz, `${hz} Hz`] as const)}
              onChange={(a4Hz) => setSettings("a4Hz", a4Hz)}
            />
          </div>
          <Show when={settings.instrument === "bass"} fallback={<PlaysWith />}>
            <Segments
              label={t().goingDown}
              shown
              hint={t().hints.goingDown}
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
              <span>
                <Named name={t().forgetFingers} hint={t().hints.forgetFingers} />
              </span>
            </button>
          </Show>
          <Check
            label={t().leftHanded}
            hint={t().hints.leftHanded}
            checked={settings.leftHanded}
            onChange={(on) => setSettings("leftHanded", on)}
          />
          <h2>{t().theApp}</h2>
          <div class="pair">
            <Choice
              label={t().language}
              value={settings.language}
              options={Object.entries(LANGUAGES) as [Language, string][]}
              onChange={(language) => setSettings("language", language)}
            />
            <Way icon="flask" name={t().trials} hint={t().hints.trials} onClick={props.onTrials} />
          </div>
        </section>
      </form>
      <VersionInfo />
      <button type="button" class="plain" onClick={props.onLicenses}>
        {t().licenses}
      </button>
    </Inner>
  );
}
