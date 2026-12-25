import { type AudioInput, CALIBRATION_NOTES } from "@bassup/audio";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { Icon, IconButton } from "./icons.tsx";
import { Level } from "./Level.tsx";
import { t } from "./settings.ts";

/** Without a note for this long, the microphone is probably not hearing it. */
const NOT_HEARD = 10_000;

/** Learns how loud the player sounds. */
export function Calibration(props: {
  heard: number;
  input: AudioInput;
  gate: number;
  onBack: () => void;
  /** Goes on without listening, when it is possible. */
  onFollow: (() => void) | undefined;
}) {
  const [late, setLate] = createSignal(false);
  const done = () => props.heard >= CALIBRATION_NOTES;
  createEffect(() => {
    if (done()) return;
    setLate(false);
    const timer = setTimeout(() => setLate(true), NOT_HEARD);
    onCleanup(() => clearTimeout(timer));
  });
  return (
    <main class="stage poster">
      <header>
        <span class="hidden-text">{t().step(props.heard, CALIBRATION_NOTES)}</span>
        <Icon name="mic" />
        <IconButton icon="close" label={t().back} onClick={props.onBack} />
      </header>
      <section class="prompt" aria-live="polite">
        <Dots heard={props.heard} />
        <h1 class="small">{t().calibrate}</h1>
        <p class="feedback">{done() ? t().mute : late() ? t().notHeard : t().calibrateHint}</p>
        <Show when={!done() && late() && props.onFollow}>
          <button type="button" onClick={() => props.onFollow?.()}>
            {t().withoutMicrophone}
          </button>
        </Show>
      </section>
      <footer>
        <Level input={props.input} gate={props.gate} />
      </footer>
    </main>
  );
}

/** One for each note that it needs, inside the hole of the bass. */
export function Dots(props: { heard: number }) {
  return (
    <div class="hole" aria-hidden="true">
      <For each={Array.from({ length: CALIBRATION_NOTES }, (_, i) => i)}>
        {(i) => (
          <span classList={{ on: i < props.heard }}>
            <Icon name="check" />
          </span>
        )}
      </For>
    </div>
  );
}
