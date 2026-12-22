import { exerciseLibrary, tuningLibrary } from "@bassup/content";
import { type Instrument, type NeckOptions, NOTATIONS, type Tuning } from "@bassup/core";
import { createEffect } from "solid-js";
import { createStore } from "solid-js/store";
import * as v from "valibot";
import { LANGUAGES, type Language, texts } from "./i18n.ts";

const KEY = "bassup.settings";
export const FRETS = [19, 20, 21, 22, 24];
export const ZONES = [5, 7, 12];

const defaultLanguage: Language = navigator.language.startsWith("es") ? "es" : "en";
const languages = Object.keys(LANGUAGES) as Language[];

/** Each field falls back alone, so an old or broken value never blocks the app. */
const schema = v.object({
  tuningId: v.fallback(v.picklist(tuningLibrary.map((t) => t.id)), tuningLibrary[0]?.id ?? ""),
  /** The last one, to start again with it. */
  exerciseId: v.fallback(v.picklist(exerciseLibrary.map((e) => e.id)), "one-note"),
  frets: v.fallback(v.picklist(FRETS), 20),
  leftHanded: v.fallback(v.boolean(), false),
  zone: v.fallback(v.picklist(ZONES), 12),
  accidentals: v.fallback(v.boolean(), false),
  skippedStrings: v.fallback(v.array(v.number()), []),
  skippedNotes: v.fallback(v.array(v.number()), []),
  notation: v.fallback(v.picklist(NOTATIONS), "both"),
  language: v.fallback(v.picklist(languages), defaultLanguage),
  deviceId: v.fallback(v.string(), ""),
});

function load() {
  let saved: unknown = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {}
  const result = v.safeParse(schema, saved);
  return result.success ? result.output : v.parse(schema, {});
}

export const [settings, setSettings] = createStore(load());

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
  kind: "bass",
  frets: settings.frets,
  handedness: settings.leftHanded ? "left" : "right",
});

export const neckOptions = (): NeckOptions => ({
  maxFret: settings.zone,
  accidentals: settings.accidentals,
  skippedStrings: settings.skippedStrings,
  skippedNotes: settings.skippedNotes,
});

export function tuning(): Tuning {
  const found = tuningLibrary.find((each) => each.id === settings.tuningId);
  return { strings: found?.strings ?? [], a4Hz: 440 };
}
