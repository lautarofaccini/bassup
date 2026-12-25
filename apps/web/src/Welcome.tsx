import { tuningLibrary } from "@bassup/content";
import { NOTATIONS } from "@bassup/core";
import { For } from "solid-js";
import { Choice } from "./fields.tsx";
import { defaultNotation, LANGUAGES, type Language } from "./i18n.ts";
import { Segments } from "./icons.tsx";
import { tuningOptions } from "./names.ts";
import { status } from "./progress.ts";
import { setSettings, settings, t, tuning } from "./settings.ts";

const STRINGS = [4, 5, 6] as const;

/** The first time: what the app cannot guess, and where to start. */
export function Welcome(props: { onStart: () => void; onAssess: () => void }) {
  const strings = () => tuning().strings.length;
  const leave = (next: () => void) => {
    setSettings("welcomed", true);
    next();
  };
  return (
    <main class="welcome">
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
      <form class="body" onSubmit={(event) => event.preventDefault()}>
        <h2>{t().yourBass}</h2>
        <Segments
          label={t().strings}
          shown
          value={strings()}
          options={STRINGS.map((count) => [count, String(count)] as const)}
          onChange={(count) => {
            const first = tuningLibrary.find((each) => each.strings.length === count);
            if (first) setSettings("tuningId", first.id);
          }}
        />
        <Choice
          label={t().tuning}
          value={settings.tuningId}
          options={tuningOptions(strings())}
          onChange={(id) => setSettings("tuningId", id)}
        />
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
