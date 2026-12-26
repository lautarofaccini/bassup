import { STRING_COUNTS } from "@bassup/content";
import {
  NOTATIONS,
  type Note,
  parseNote,
  pitchClassOf,
  SPELLINGS,
  stringNumber,
} from "@bassup/core";
import { For, type JSX, Show } from "solid-js";
import { isCalibrated } from "./calibration.ts";
import { DeviceChoice } from "./DeviceChoice.tsx";
import { Download } from "./Download.tsx";
import { Choice, Switch, Way } from "./fields.tsx";
import { Icon, Segments } from "./icons.tsx";
import { thickness } from "./Neck.tsx";
import { openName, shortName, tuningOptions } from "./names.ts";
import { type Moves, PlaceScreen } from "./Shell.tsx";
import { CUSTOM, setCustomTuning, setSettings, settings, t, tuning } from "./settings.ts";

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

/** The strings, with their real thickness, and how to tune them. */
function Strings(props: { onTune: () => void }) {
  const strings = () => tuning().strings;
  const height = () => strings().length * 28;
  const y = (string: number) => (strings().length - 1 - string) * 28 + 14;
  return (
    <section class="bass">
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
        <div class="tuning">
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
          <button type="button" class="primary" onClick={props.onTune}>
            <Icon name="fork" />
            {t().tune}
          </button>
        </div>
        <Show when={settings.tuningId === CUSTOM}>
          <CustomTuning />
        </Show>
      </form>
    </section>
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
    onMore: () => void;
  },
): JSX.Element {
  const listening = () => {
    if (!settings.listens) return t().notListening;
    return isCalibrated() ? t().hints.microphone : t().hints.notCalibrated;
  };
  return (
    <PlaceScreen
      at="gear"
      onGo={props.onGo}
      onTune={props.onTune}
      onInstrument={props.onInstrument}
    >
      <div class="column">
        <Strings onTune={props.onTune} />
        <Segments
          label={t().notation}
          shown
          hint={t().hints.notation}
          value={settings.notation}
          options={NOTATIONS.map((each) => [each, t().notations[each]] as const)}
          onChange={(notation) => setSettings("notation", notation)}
        />
        <Segments
          label={t().spelling}
          shown
          hint={t().hints.spelling}
          value={settings.spelling}
          options={SPELLINGS.map((each) => [each, t().spellings[each]] as const)}
          onChange={(spelling) => setSettings("spelling", spelling)}
        />
      </div>
      <div class="column">
        <section class="switches">
          <h2>{t().howItListens}</h2>
          <Switch
            icon="mic"
            name={t().microphone}
            hint={listening()}
            on={settings.listens}
            onChange={(on) => setSettings("listens", on)}
          />
          <Show when={settings.listens}>
            <div class="device">
              <DeviceChoice kind="microphone" />
              <button type="button" onClick={props.onCalibrate}>
                {isCalibrated() ? t().calibrateAgain : t().calibrateNow}
              </button>
            </div>
            <Switch
              icon="camera"
              name={t().camera}
              hint={t().hints.camera}
              on={settings.camera}
              onChange={(on) => setSettings("camera", on)}
            />
            <Show when={settings.camera}>
              <div class="device">
                <DeviceChoice kind="camera" />
                <button type="button" onClick={props.onCamera}>
                  {t().testCamera}
                </button>
              </div>
            </Show>
          </Show>
        </section>
        <section class="switches">
          <h2>{t().whilePlaying}</h2>
          <For each={SWITCHES}>
            {([icon, setting, text]) => (
              <Switch
                icon={icon}
                name={t()[text]}
                hint={t().hints[text]}
                on={settings[setting]}
                onChange={(on) => setSettings(setting, on)}
              />
            )}
          </For>
        </section>
      </div>
      <div class="ways">
        <Way icon="user" name={t().profile} hint={t().hints.profile} onClick={props.onProfile} />
        <Way icon="gear" name={t().more} hint={t().hints.more} onClick={props.onMore} />
        <Download />
      </div>
    </PlaceScreen>
  );
}
