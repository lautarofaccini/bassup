import { type Progression, patternName, progressionLibrary } from "@bassup/content";
import { FASTEST_BPM, SLOWEST_BPM } from "@bassup/core";
import { createResource, createSignal, For, Show } from "solid-js";
import { type Clip, clipsOf, deleteClip } from "./clips.ts";
import { JAM_SECONDS, jamScale, jamScales, progressionName, RANDOM } from "./jam.ts";
import { noteName } from "./names.ts";
import { Check } from "./Setup.tsx";
import { setSettings, settings, t } from "./settings.ts";

const STEP = 5;
const GUIDES = ["none", "tonic", "scale"] as const;

/** Everything is optional: it can start as it is. */
export function Improvise(props: {
  onStart: () => void;
  onOpen: (clip: Clip) => void;
  onBack: () => void;
}) {
  const jam = () => settings.jam;
  const [clips, { refetch }] = createResource(() =>
    clipsOf(settings.profileId).catch((error) => {
      console.warn(error);
      return [];
    }),
  );
  const [deleting, setDeleting] = createSignal<string | null>(null);
  const faster = (by: number) =>
    setSettings("jam", "bpm", Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, jam().bpm + by)));
  const name = (each: Progression) => progressionName(jam().tonic, each);
  const date = (at: number) =>
    new Date(at).toLocaleDateString(settings.language === "es" ? "es-419" : "en", {
      day: "numeric",
      month: "short",
    });
  return (
    <main class="setup">
      <h1>{t().improvise}</h1>
      <p>{t().improviseHint(JAM_SECONDS / 60)}</p>
      <div class="bpm">
        <button type="button" aria-label={t().slower} onClick={() => faster(-STEP)}>
          −
        </button>
        <strong>{jam().bpm} BPM</strong>
        <button type="button" aria-label={t().faster} onClick={() => faster(STEP)}>
          +
        </button>
      </div>
      <Check
        label={t().metronome}
        checked={jam().click}
        onChange={(on) => setSettings("jam", "click", on)}
      />
      <label>
        {t().key}
        <select
          value={jam().tonic}
          onChange={(event) => setSettings("jam", "tonic", Number(event.currentTarget.value))}
        >
          <For each={Array.from({ length: 12 }, (_, i) => i)}>
            {(note) => <option value={note}>{noteName(note)}</option>}
          </For>
        </select>
      </label>
      <label>
        {t().guitar}
        <select
          value={jam().backing}
          onChange={(event) => setSettings("jam", "backing", event.currentTarget.value)}
        >
          <option value="none">{t().noGuitar}</option>
          <option value={RANDOM}>{t().surpriseMe}</option>
          <For each={progressionLibrary}>
            {(each) => <option value={each.id}>{name(each)}</option>}
          </For>
        </select>
      </label>
      <Show when={jam().backing !== "none"}>
        <small>{t().headphones}</small>
      </Show>
      <label>
        {t().scale}
        <select
          value={jamScale()?.id}
          onChange={(event) => setSettings("jam", "scale", event.currentTarget.value)}
        >
          <For each={jamScales()}>
            {({ id }) => <option value={id}>{patternName(id)?.[settings.language]}</option>}
          </For>
        </select>
      </label>
      <fieldset class="toggles">
        <legend>{t().guide}</legend>
        <For each={GUIDES}>
          {(guide) => (
            <button
              type="button"
              aria-pressed={jam().guide === guide}
              onClick={() => setSettings("jam", "guide", guide)}
            >
              {t().guides[guide]}
            </button>
          )}
        </For>
      </fieldset>
      <Check
        label={t().withCamera}
        checked={settings.camera}
        onChange={(on) => setSettings("camera", on)}
      />
      <button type="button" class="primary" onClick={() => props.onStart()}>
        {t().start}
      </button>
      <Show when={clips()?.length}>
        <section class="today">
          <h2>{t().savedTakes}</h2>
          <ul class="list">
            <For each={clips()}>
              {(clip) => (
                <li class="choice">
                  <button type="button" onClick={() => props.onOpen(clip)}>
                    {clip.name}{" "}
                    <small>
                      {date(clip.at)} · {t().bars(clip.bars)}
                    </small>
                  </button>
                  <button
                    type="button"
                    classList={{ error: deleting() === clip.id }}
                    aria-label={`${t().deleteTake}: ${clip.name}`}
                    onClick={() => {
                      if (deleting() !== clip.id) return setDeleting(clip.id);
                      void deleteClip(clip.id).then(refetch);
                    }}
                  >
                    {deleting() === clip.id ? t().deleteTake : "✕"}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}
