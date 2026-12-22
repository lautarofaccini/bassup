import type { AudioInput } from "@bassup/audio";
import { centsFrom, IN_TUNE, pitchClassOf, stringNumber, writeName } from "@bassup/core";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { Level } from "./Level.tsx";
import { noteName } from "./names.ts";
import { settings, t, tuning } from "./settings.ts";

/** Readings that make the needle steady: one comes every 43 ms. */
const SMOOTH = 7;
/** Readings in a row, in tune, to go to the next string. */
const HOLD = 14;
const CLEAR = 0.9;
/** How much louder than the background a string has to sound. */
const ABOVE_NOISE = 3;
const QUIET = 0.002;
/** Time to see that it is in tune. */
const PRAISE = 900;
/** Cents at each end of the scale. */
const SCALE = 50;

/** One string after the other, without touching anything. */
export function Tuner(props: { input: AudioInput; onBack: () => void }) {
  const { input } = props;
  const { strings, a4Hz } = tuning();
  const [string, setString] = createSignal(0);
  const [tuned, setTuned] = createSignal<readonly number[]>([]);
  const [cents, setCents] = createSignal<number | null>(null);
  const [good, setGood] = createSignal(false);
  const target = () => strings[string()];
  let latest: number[] = [];
  let held = 0;
  let noise = 1;
  /** The previous string may still be ringing until the next pluck. */
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function go(to: number) {
    clearTimeout(timer);
    latest = [];
    held = 0;
    setGood(false);
    setCents(null);
    setString(to);
  }

  function done() {
    setGood(true);
    setTuned((before) => [...new Set([...before, string()])]);
    timer = setTimeout(() => {
      const next = strings.findIndex((_, i) => !tuned().includes(i));
      if (next < 0) return;
      waiting = true;
      go(next);
    }, PRAISE);
  }

  onCleanup(
    input.onNote(() => {
      waiting = false;
      latest = [];
    }),
  );
  onCleanup(
    input.onReading(({ hz, clarity, level }) => {
      noise = Math.min(Math.max(level, 1e-5), noise * 1.002);
      const heard = clarity > CLEAR && level > Math.max(QUIET, ABOVE_NOISE * noise);
      if (!heard || waiting || good()) return;
      latest = [...latest, hz].slice(-SMOOTH);
      const now = centsFrom(target()?.midi ?? 0, latest, a4Hz);
      setCents(now);
      held = now !== null && Math.abs(now) <= IN_TUNE ? held + 1 : 0;
      if (held >= HOLD) done();
    }),
  );
  onCleanup(() => clearTimeout(timer));

  const hint = () => {
    const now = cents();
    if (good()) return t().tunerSteps.good;
    if (now === null) return t().tunerSteps.play;
    if (Math.abs(now) <= IN_TUNE) return "\u00a0";
    return now < 0 ? t().tunerSteps.low : t().tunerSteps.high;
  };
  /** Too far for the needle: says which note it is. */
  const other = () => {
    const now = cents();
    if (now === null || Math.abs(now) <= SCALE) return "\u00a0";
    return t().soundsLike(noteName(Math.round((target()?.midi ?? 0) + now / 100)));
  };
  const name = (i: number) => {
    const { letter = "", accidental = "" } = strings[i] ?? {};
    return writeName(letter + accidental, settings.notation);
  };
  const place = () => 50 + (50 * Math.max(-SCALE, Math.min(SCALE, cents() ?? 0))) / SCALE;

  return (
    <main class="stage" classList={{ right: good() }}>
      <header>
        <div class="toggles">
          <For each={strings.map((_, i) => i).toReversed()}>
            {(i) => (
              <button type="button" aria-pressed={i === string()} onClick={() => go(i)}>
                {stringNumber(tuning(), i)} · {noteName(pitchClassOf(strings[i]?.midi ?? 0))}
                {tuned().includes(i) ? " ✓" : ""}
              </button>
            )}
          </For>
        </div>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
      </header>
      <section class="prompt" aria-live="polite">
        <p class="string-name">
          {tuned().length === strings.length
            ? t().allTuned
            : t().stringLabel(stringNumber(tuning(), string()))}
        </p>
        <h1>{name(string())}</h1>
        <p class="feedback">{hint()}</p>
        <div class="needle" aria-hidden="true">
          <Show when={cents() !== null}>
            <div class="mark" style={{ left: `${place()}%` }} />
          </Show>
        </div>
        <p>{other()}</p>
      </section>
      <footer>
        <Level input={input} gate={QUIET} />
      </footer>
    </main>
  );
}
