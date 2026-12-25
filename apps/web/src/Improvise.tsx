import { type Progression, patternName, progressionLibrary } from "@bassup/content";
import { FASTEST_BPM, SLOWEST_BPM } from "@bassup/core";
import { For, Show } from "solid-js";
import { IconButton, Segments } from "./icons.tsx";
import { jamScale, jamScales, progressionName, RANDOM } from "./jam.ts";
import { noteName } from "./names.ts";
import { setSettings, settings, t } from "./settings.ts";
import { TempoChoice } from "./TempoChoice.tsx";

const STEP = 5;
const GUIDES = ["none", "tonic", "scale"] as const;

/** Everything is optional: it can start as it is. */
export function ImproviseCard(props: { onStart: () => void }) {
  const jam = () => settings.jam;
  const faster = (by: number) =>
    setSettings("jam", "bpm", Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, jam().bpm + by)));
  const name = (each: Progression) => progressionName(jam().tonic, each);
  return (
    <section class="card">
      <div class="row">
        <h2>{t().improvise}</h2>
        <IconButton
          icon="start"
          class="primary big"
          label={t().startImprovising}
          onClick={props.onStart}
        />
      </div>
      <TempoChoice text={`${jam().bpm} BPM`} by={STEP} onChange={faster}>
        <IconButton
          icon="metronome"
          label={t().metronome}
          pressed={jam().click}
          onClick={() => setSettings("jam", "click", !jam().click)}
        />
      </TempoChoice>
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
        {t().backing[settings.instrument]}
        <select
          value={jam().backing}
          onChange={(event) => setSettings("jam", "backing", event.currentTarget.value)}
        >
          <option value="none">{t().noBacking}</option>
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
      <Segments
        label={t().guide}
        shown
        value={jam().guide}
        options={GUIDES.map((guide) => [guide, t().guides[guide]] as const)}
        onChange={(guide) => setSettings("jam", "guide", guide)}
      />
    </section>
  );
}
