import { type Exercise, tuningLibrary, tuningStrings, tuningsFor } from "@bassup/content";
import {
  FASTEST_BPM,
  formatNote,
  HABITS,
  INSTRUMENTS,
  type Instrument,
  type InstrumentKind,
  type NeckOptions,
  NOTATIONS,
  type Note,
  SLOWEST_BPM,
  SPELLINGS,
  type Tuning,
} from "@bassup/core";
import { createEffect } from "solid-js";
import { createStore } from "solid-js/store";
import * as v from "valibot";
import { defaultNotation, LANGUAGES, type Language, texts } from "./i18n.ts";

const KEY = "bassup.settings";
export const FRETS = [19, 20, 21, 22, 24];
export const ZONES = [5, 7, 12];
export const A4 = [432, 438, 439, 440, 441, 442, 443, 444];
export const MINUTES = [1, 5, 15, 30];
export const PACES = [2, 3, 4, 5, 6, 8, 10, 15];
/** Tuning that is not in the library: the notes are in `customTuning`. */
export const CUSTOM = "custom";

const defaultLanguage: Language = navigator.language.startsWith("es") ? "es" : "en";
const languages = Object.keys(LANGUAGES) as Language[];

/** Each field falls back alone, so an old or broken value never blocks the app. */
const schema = v.object({
  /** These, `listens`, `camera` and `filmsTests` stay on this device. The rest belongs to the profile. */
  welcomed: v.fallback(v.boolean(), true),
  /** Recommends the desktop app at the start. */
  offersDesktop: v.fallback(v.boolean(), true),
  profileId: v.fallback(v.string(), ""),
  deviceId: v.fallback(v.string(), ""),
  cameraId: v.fallback(v.string(), ""),
  /** Their names, for when the browser changes the ids. */
  deviceName: v.fallback(v.string(), ""),
  cameraName: v.fallback(v.string(), ""),
  instrument: v.fallback(v.picklist(INSTRUMENTS), "bass"),
  /** Those that were already prepared. */
  started: v.fallback(v.array(v.picklist(INSTRUMENTS)), []),
  /** What the other instruments were left with. */
  kept: v.fallback(v.record(v.picklist(INSTRUMENTS), v.record(v.string(), v.unknown())), {}),
  tuningId: v.fallback(
    v.picklist([...tuningLibrary.map((t) => t.id), CUSTOM]),
    tuningLibrary[0]?.id ?? "",
  ),
  customTuning: v.fallback(
    v.pipe(
      v.array(v.string()),
      v.check((strings) => v.safeParse(tuningStrings, strings).success),
    ),
    ["E1", "A1", "D2", "G2"],
  ),
  spelling: v.fallback(v.picklist(SPELLINGS), "both"),
  a4Hz: v.fallback(v.picklist(A4), 440),
  frets: v.fallback(v.picklist(FRETS), 20),
  leftHanded: v.fallback(v.boolean(), false),
  zone: v.fallback(v.picklist(ZONES), 12),
  accidentals: v.fallback(v.boolean(), false),
  skippedStrings: v.fallback(v.array(v.number()), []),
  skippedNotes: v.fallback(v.array(v.number()), []),
  sounds: v.fallback(v.boolean(), true),
  voice: v.fallback(v.boolean(), false),
  /** Metronome over the notes, not only before them. */
  metronome: v.fallback(v.boolean(), true),
  bassControl: v.fallback(v.boolean(), true),
  /** Going down a string, the same finger of the right hand plays again. */
  rakes: v.fallback(v.boolean(), true),
  /** A guitar is played with a pick, and not with the fingers. */
  picks: v.fallback(v.boolean(), true),
  /** What the corrections in the tablatures say about how this player plucks. */
  habits: v.fallback(v.record(v.picklist(HABITS), v.number()), {}),
  /** Without it, the app shows and the player follows. */
  listens: v.fallback(v.boolean(), true),
  /** The camera checks where each note is played. */
  camera: v.fallback(v.boolean(), true),
  /** The test mode films what is played. */
  filmsTests: v.fallback(v.boolean(), true),
  /** Minutes of the daily practice. Null has no end. */
  minutes: v.fallback(v.nullable(v.picklist(MINUTES)), 5),
  /** Seconds for each question when the app does not listen. */
  pace: v.fallback(v.picklist(PACES), 5),
  /** How to improvise. */
  jam: v.fallback(
    v.object({
      bpm: v.pipe(v.number(), v.integer(), v.minValue(SLOWEST_BPM), v.maxValue(FASTEST_BPM)),
      click: v.boolean(),
      /** A progression, "random" or "none". */
      backing: v.string(),
      tonic: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(11)),
      scale: v.string(),
      guide: v.picklist(["none", "tonic", "scale"]),
    }),
    { bpm: 80, click: true, backing: "none", tonic: 9, scale: "minor-pentatonic", guide: "none" },
  ),
  /** Lessons already read. */
  seen: v.fallback(v.array(v.string()), []),
  notation: v.fallback(v.picklist(NOTATIONS), defaultNotation(defaultLanguage)),
  language: v.fallback(v.picklist(languages), defaultLanguage),
});

type Settings = v.InferOutput<typeof schema>;

/** Each instrument has its own. The rest belongs to the player. */
const OWN = [
  "tuningId",
  "customTuning",
  "frets",
  "zone",
  "accidentals",
  "skippedStrings",
  "skippedNotes",
  "habits",
  "jam",
] as const satisfies readonly (keyof Settings)[];

/** How each instrument starts. */
const FIRST: Record<InstrumentKind, Partial<Settings>> = {
  bass: {},
  guitar: {
    tuningId: "guitar-6-e",
    customTuning: ["E2", "A2", "D3", "G3", "B3", "E4"],
    frets: 22,
  },
};

function read(saved: object): Settings {
  const found = v.parse(schema, saved);
  const { instrument, tuningId } = found;
  const isOwn = tuningId === CUSTOM || tuningsFor(instrument).some(({ id }) => id === tuningId);
  return isOwn ? found : v.parse(schema, { ...saved, ...FIRST[instrument] });
}

function load(): Settings {
  try {
    return read(JSON.parse(localStorage.getItem(KEY) ?? '{ "welcomed": false }'));
  } catch {
    return read({});
  }
}

export const [settings, setSettings] = createStore(load());

const copy = (): Record<string, unknown> => JSON.parse(JSON.stringify(settings));

/** Changes the instrument. What was chosen for the other one waits for it. */
export function useInstrument(instrument: InstrumentKind) {
  if (instrument === settings.instrument) return;
  const all = copy();
  const own = Object.fromEntries(OWN.map((key) => [key, all[key]]));
  for (const key of OWN) delete all[key];
  const { kept } = settings;
  setSettings(
    read({
      ...all,
      ...FIRST[instrument],
      ...kept[instrument],
      instrument,
      kept: { ...kept, [settings.instrument]: own },
    }),
  );
}

/** What goes with the profile to other devices. */
export function profileSettings(): Record<string, unknown> {
  const here = Object.keys(ofThisDevice());
  return Object.fromEntries(Object.entries(copy()).filter(([key]) => !here.includes(key)));
}

/** What stays on this device. */
function ofThisDevice() {
  const { welcomed, offersDesktop, profileId, listens, camera, filmsTests } = settings;
  const { deviceId, cameraId, deviceName, cameraName } = settings;
  return {
    welcomed,
    offersDesktop,
    profileId,
    listens,
    camera,
    filmsTests,
    deviceId,
    cameraId,
    deviceName,
    cameraName,
  };
}

/** Without settings of its own, the profile takes the current ones. */
export function useProfile(profileId: string, saved: Readonly<Record<string, unknown>> | null) {
  setSettings(saved ? read({ ...saved, ...ofThisDevice(), profileId }) : { profileId });
}

export function saveSettings() {
  createEffect(() => {
    const json = JSON.stringify(settings);
    try {
      localStorage.setItem(KEY, json);
    } catch {}
  });
  createEffect(() => {
    document.documentElement.lang = settings.language;
  });
}

export const t = () => texts[settings.language];

export const instrument = (): Instrument => ({
  kind: settings.instrument,
  frets: settings.frets,
  handedness: settings.leftHanded ? "left" : "right",
});

export const neckOptions = ({ neck }: Pick<Exercise, "neck">): NeckOptions => ({
  maxFret: Math.min(settings.zone, neck?.maxFret ?? settings.zone),
  accidentals: neck?.accidentals ?? settings.accidentals,
  skippedStrings: settings.skippedStrings,
  skippedNotes: settings.skippedNotes,
});

export function tuning(): Tuning {
  const found = tuningLibrary.find((each) => each.id === settings.tuningId);
  const strings = found?.strings ?? v.parse(tuningStrings, settings.customTuning);
  return { strings, a4Hz: settings.a4Hz };
}

/** Starts the custom tuning from the one in use. */
export const setCustomTuning = (strings: readonly Note[]) =>
  setSettings({ tuningId: CUSTOM, customTuning: strings.map(formatNote), skippedStrings: [] });
