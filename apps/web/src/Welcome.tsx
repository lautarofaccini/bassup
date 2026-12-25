import { STRING_COUNTS, tuningsFor } from "@bassup/content";
import { NOTATIONS } from "@bassup/core";
import { For, Show } from "solid-js";
import { Choice } from "./fields.tsx";
import { BetaTag, InstrumentCards } from "./Instruments.tsx";
import { defaultNotation, LANGUAGES, type Language } from "./i18n.ts";
import { IconButton, Segments } from "./icons.tsx";
import { tuningOptions } from "./names.ts";
import { status, switchInstrument } from "./progress.ts";
import { setSettings, settings, t, tuning } from "./settings.ts";

/** The first time with the app or with an instrument: what it cannot guess, and where to start. */
export function Welcome(props: {
  onStart: () => void;
  onAssess: () => void;
  /** Only when there is somewhere to go back to: the app is known, and the instrument is new. */
  onBack: (() => void) | undefined;
}) {
  const strings = () => tuning().strings.length;
  const leave = (next: () => void) => {
    setSettings({
      welcomed: true,
      started: [...new Set([...settings.started, settings.instrument])],
    });
    next();
  };
  return (
    <main class="welcome">
      <Show
        when={props.onBack}
        fallback={
          <header class="title">
            <h1>Bassup</h1>
            <fieldset class="languages">
              <legend class="hidden-text">{t().language}</legend>
              <For each={Object.entries(LANGUAGES) as [Language, string][]}>
                {([language, name]) => (
                  <button
                    type="button"
                    lang={language}
                    aria-pressed={settings.language === language}
                    onClick={() => setSettings({ language, notation: defaultNotation(language) })}
                  >
                    {name}
                  </button>
                )}
              </For>
            </fieldset>
          </header>
        }
      >
        <header class="title">
          <h1>
            {t().yourInstrument[settings.instrument]} <BetaTag kind={settings.instrument} />
          </h1>
          <IconButton
            icon="close"
            class="state"
            label={t().back}
            onClick={() => props.onBack?.()}
          />
        </header>
      </Show>
      <form class="body" onSubmit={(event) => event.preventDefault()}>
        <Show when={!props.onBack}>
          <h2>{t().whichInstrument}</h2>
          <InstrumentCards onChoose={switchInstrument} />
        </Show>
        <Segments
          label={t().strings}
          shown
          value={strings()}
          options={STRING_COUNTS[settings.instrument].map(
            (count) => [count, String(count)] as const,
          )}
          onChange={(count) => {
            const first = tuningsFor(settings.instrument).find(
              (each) => each.strings.length === count,
            );
            if (first) setSettings("tuningId", first.id);
          }}
        />
        <Choice
          label={t().tuning}
          value={settings.tuningId}
          options={tuningOptions(strings())}
          onChange={(id) => setSettings("tuningId", id)}
        />
        <Show when={settings.instrument === "guitar"}>
          <PlaysWith />
        </Show>
        <Show when={!props.onBack}>
          <Segments
            label={t().hand}
            shown
            value={settings.leftHanded ? "left" : "right"}
            options={[
              ["right", t().hands.right],
              ["left", t().hands.left],
            ]}
            onChange={(hand) => setSettings("leftHanded", hand === "left")}
          />
          <Segments
            label={t().notation}
            shown
            value={settings.notation}
            options={NOTATIONS.map((each) => [each, t().notations[each]] as const)}
            onChange={(notation) => setSettings("notation", notation)}
          />
          <p>{t().privacy}</p>
        </Show>
        <div class="actions">
          <button type="button" class="primary" onClick={() => leave(props.onStart)}>
            {t().fromZero}
          </button>
          <button
            type="button"
            disabled={status() !== "ready"}
            onClick={() => leave(props.onAssess)}
          >
            {t().findLevel}
          </button>
        </div>
      </form>
    </main>
  );
}

/** What moves the strings of a guitar. */
export function PlaysWith() {
  return (
    <Segments
      label={t().playsWith}
      shown
      value={settings.picks ? "pick" : "fingers"}
      options={[
        ["pick", t().pick],
        ["fingers", t().fingers],
      ]}
      onChange={(what) => setSettings("picks", what === "pick")}
    />
  );
}
