import { isDesktop, nativeDevices } from "@bassup/audio";
import { STRING_COUNTS, tuningLibrary } from "@bassup/content";
import {
  isNatural,
  NOTATIONS,
  type Note,
  parseNote,
  pitchClassOf,
  SPELLINGS,
  stringNumber,
} from "@bassup/core";
import { createResource, createSignal, For, type JSX, Show } from "solid-js";
import { reconcile } from "solid-js/store";
import { isCalibrated } from "./calibration.ts";
import { Download } from "./Download.tsx";
import { Check, Choice } from "./fields.tsx";
import { LANGUAGES, type Language } from "./i18n.ts";
import { Icon, IconButton, type IconName, Segments } from "./icons.tsx";
import { thickness } from "./Neck.tsx";
import { noteName, openName, shortName, tuningOptions } from "./names.ts";
import { type Moves, PlaceScreen } from "./Shell.tsx";
import {
  A4,
  CUSTOM,
  FRETS,
  setCustomTuning,
  setSettings,
  settings,
  t,
  tuning,
  ZONES,
} from "./settings.ts";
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

/** Lowest and highest open string. */
const OPEN = { bass: [21, 55], guitar: [28, 67] } as const;
/** Longest jump between two strings. */
const JUMP = 12;
const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const noteAt = (midi: number): Note | null =>
  parseNote(`${NAMES[pitchClassOf(midi)]}${Math.floor(midi / 12) - 1}`);

/** Each string has to be higher than the one before. */
function CustomTuning() {
  const [LOWEST, HIGHEST] = OPEN[settings.instrument];
  const isGuitar = settings.instrument === "guitar";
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
    // On a bass, a fifth string is usually lower, and a sixth one higher.
    while (all.length < count) {
      if ((isGuitar || all.length === 4) && (all[0] ?? 0) - 5 >= LOWEST)
        all.unshift((all[0] ?? 0) - 5);
      else all.push((all.at(-1) ?? 0) + 5);
    }
    if (!isGuitar && all.length > count && all.length === 6) all.pop();
    while (all.length > count) all.shift();
    change(all);
  };
  const options = (string: number) => {
    const from = string === 0 ? LOWEST : (midi()[string - 1] ?? 0) + 1;
    const to = string === 0 ? LOWEST + 24 : Math.min(HIGHEST, from + JUMP - 1);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i).map((each) => {
      const note = noteAt(each);
      return [each, note ? openName(note) + note.octave : ""] as const;
    });
  };
  return (
    <>
      <Choice
        label={t().stringCount}
        value={strings().length}
        options={STRING_COUNTS[settings.instrument].map((count) => [count, String(count)] as const)}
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

const tuningName = () => {
  const found = tuningLibrary.find(({ id }) => id === settings.tuningId);
  return found ? found.name[settings.language] : t().customTuning;
};

/** The strings, with their real thickness, and how to tune them. */
function Strings(props: { onTune: () => void }) {
  const strings = () => tuning().strings;
  const height = () => strings().length * 28;
  const y = (string: number) => (strings().length - 1 - string) * 28 + 14;
  return (
    <section class="bass">
      <div class="row">
        <h2>{tuningName()}</h2>
        <IconButton icon="fork" class="primary" label={t().tune} onClick={props.onTune} />
      </div>
      <svg viewBox={`0 0 350 ${height()}`} aria-hidden="true">
        <For each={strings()}>
          {(note, string) => (
            <>
              <text x="0" y={y(string()) + 7}>
                {shortName(note)}
              </text>
              <line
                x1="62"
                x2="350"
                y1={y(string())}
                y2={y(string())}
                stroke-width={thickness(string(), strings().length)}
              />
            </>
          )}
        </For>
      </svg>
      <form onSubmit={(event) => event.preventDefault()}>
        <Choice
          label={t().tuning}
          value={settings.tuningId}
          options={[...tuningOptions(), [CUSTOM, t().customTuning]]}
          onChange={(id) =>
            id === CUSTOM
              ? setCustomTuning(tuning().strings)
              : setSettings({ tuningId: id, skippedStrings: [] })
          }
        />
        <Show when={settings.tuningId === CUSTOM}>
          <CustomTuning />
        </Show>
      </form>
    </section>
  );
}

/** A microphone or a camera: pressing its icon turns it on or off. */
function Device(props: {
  icon: IconName;
  name: string;
  state: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: JSX.Element;
}) {
  return (
    <div class="device">
      <IconButton
        icon={props.icon}
        label={props.name}
        pressed={props.on}
        onClick={() => props.onToggle(!props.on)}
      />
      <p>
        {props.name}
        <small>{props.state}</small>
      </p>
      {props.children}
    </div>
  );
}

const SWITCHES = [
  ["sound", "sounds", "sounds"],
  ["metronome", "metronome", "click"],
  ["hand", "bassControl", "bassControl"],
  ["voice", "voice", "voice"],
] as const;

/** What is prepared once, and changed when something changes. */
export function Gear(
  props: Moves & {
    onCalibrate: () => void;
    onCamera: () => void;
    onProfile: () => void;
    onTrials: () => void;
    onLicenses: () => void;
  },
): JSX.Element {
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
  const inUse = (on: boolean) => (on ? t().isOn : t().isOff);
  /** The name of the switch that was pressed last: an icon alone may not be enough. */
  const [told, setTold] = createSignal<string | null>(null);
  return (
    <PlaceScreen
      at="gear"
      onGo={props.onGo}
      onTune={props.onTune}
      onInstrument={props.onInstrument}
    >
      <Strings onTune={props.onTune} />
      <Device
        icon="mic"
        name={t().microphone}
        state={settings.listens ? (isCalibrated() ? t().isReady : t().notCalibrated) : t().isOff}
        on={settings.listens}
        onToggle={(on) => setSettings("listens", on)}
      >
        <Show when={settings.listens}>
          <IconButton icon="again" label={t().calibrateAgain} onClick={props.onCalibrate} />
        </Show>
      </Device>
      <Show when={!settings.listens}>
        <small>{t().notListening}</small>
      </Show>
      <Show when={settings.listens}>
        <Device
          icon="camera"
          name={t().camera}
          state={inUse(settings.camera)}
          on={settings.camera}
          onToggle={(on) => setSettings("camera", on)}
        >
          <Show when={settings.camera}>
            <IconButton icon="eye" label={t().testCamera} onClick={props.onCamera} />
          </Show>
        </Device>
      </Show>
      <Segments
        label={t().notation}
        value={settings.notation}
        options={NOTATIONS.map((each) => [each, t().notations[each]] as const)}
        onChange={(notation) => setSettings("notation", notation)}
      />
      <Segments
        label={t().spelling}
        value={settings.spelling}
        options={SPELLINGS.map((each) => [each, t().spellings[each]] as const)}
        onChange={(spelling) => setSettings("spelling", spelling)}
      />
      <div class="switches">
        <For each={SWITCHES}>
          {([icon, setting, text]) => (
            <IconButton
              icon={icon}
              label={t()[text]}
              pressed={settings[setting]}
              onClick={() => {
                setSettings(setting, !settings[setting]);
                setTold(
                  `${t()[text]}: ${settings[setting] ? t().switchedOn : t().switchedOff}${setting === "bassControl" && settings[setting] ? `. ${t().gestures}` : ""}`,
                );
              }}
            />
          )}
        </For>
        <p role="status">{told()}</p>
      </div>
      <Download />
      <button type="button" class="wide" onClick={props.onProfile}>
        <Icon name="user" />
        {t().profile}
      </button>
      <details>
        <summary>{t().more}</summary>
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
      </details>
    </PlaceScreen>
  );
}
