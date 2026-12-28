import type { AudioInput } from "@bassup/audio";
import {
  centsFrom,
  createStringFollower,
  hzToMidi,
  IN_TUNE,
  stringNumber,
  stringToTune,
} from "@bassup/core";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { Icon, IconButton } from "./icons.tsx";
import { Level } from "./Level.tsx";
import { thickness } from "./Neck.tsx";
import { noteName, openName } from "./names.ts";
import { t, tuning } from "./settings.ts";

/** Readings that make the needle steady: one comes every 43 ms. */
const SMOOTH = 7;
/** Readings in a row to say that a string is in tune, or that it no longer is. */
const HOLD = 14;
const CLEAR = 0.9;
/** How much louder than the background a string has to sound. */
const ABOVE_NOISE = 3;
const QUIET = 0.002;
/** A string that rings loses a little pitch: it is still in tune up to here, in cents. */
const LOST = 10;
/** A string that was plucked again sounds this much louder than while it faded. */
const LOUDER = 1.3;
/** Cents at each end of the scale. */
const SCALE = 50;

/** One string after the other, without touching anything. */
export function Tuner(props: { input: AudioInput; onBack: () => void }) {
  const { input } = props;
  const { strings, a4Hz } = tuning();
  const [string, setString] = createSignal(0);
  const [tuned, setTuned] = createSignal<readonly number[]>([]);
  const [cents, setCents] = createSignal<number | null>(null);
  const good = () => tuned().includes(string()) && Math.abs(cents() ?? 0) <= LOST;
  const target = () => strings[string()];
  /** The latest pitches. */
  let latest: number[] = [];
  const follower = createStringFollower();
  let held = 0;
  let noise = 1;
  let level = 0;
  /** The lowest level since the latest pluck. */
  let faded = 0;
  /** A new pluck may be of another string. */
  let isNew = false;

  function go(to: number) {
    latest = [];
    held = 0;
    isNew = false;
    setCents(null);
    setString(to);
  }

  onCleanup(
    input.onNote(({ hz }) => {
      const isLouder = level > LOUDER * faded;
      if (!follower.pluck(hzToMidi(hz, a4Hz), isLouder)) return;
      faded = level;
      isNew = true;
      latest = [];
    }),
  );
  onCleanup(input.onCertain((hz) => follower.settle(hzToMidi(hz, a4Hz))));
  onCleanup(
    input.onReading(({ hz, clarity, level: heardNow }) => {
      level = heardNow;
      faded = Math.min(faded, level);
      noise = Math.min(Math.max(level, 1e-5), noise * 1.002);
      const heard = clarity > CLEAR && level > Math.max(QUIET, ABOVE_NOISE * noise);
      const pitch = heard ? follower.read(hzToMidi(hz, a4Hz)) : null;
      if (pitch === null) return;
      latest = [...latest, pitch].slice(-SMOOTH);
      if (isNew) {
        if (latest.length < SMOOTH) return;
        isNew = false;
        const middle = latest.toSorted((a, b) => a - b)[SMOOTH >> 1] ?? pitch;
        const next = stringToTune(strings, string(), tuned(), middle);
        if (next !== string()) return go(next);
      }
      const now = centsFrom(target()?.midi ?? 0, latest);
      setCents(now);
      if (now === null) return;
      const isTuned = tuned().includes(string());
      const isRight = Math.abs(now) <= (isTuned ? LOST : IN_TUNE);
      held = isRight === isTuned ? 0 : held + 1;
      if (held < HOLD) return;
      held = 0;
      setTuned((before) =>
        isRight ? [...before, string()] : before.filter((each) => each !== string()),
      );
    }),
  );

  const hint = () => {
    const now = cents();
    if (good()) return t().tunerSteps.good;
    if (now === null) return t().tunerSteps.play;
    if (Math.abs(now) <= IN_TUNE) return "\u00a0";
    return now < 0 ? t().tunerSteps.low : t().tunerSteps.high;
  };
  /** What comes next, or which note it is when it is too far for the needle. */
  const other = () => {
    const now = cents();
    const next = strings.findIndex((_, i) => !tuned().includes(i));
    if (good() && next >= 0) return t().nextString(stringNumber(tuning(), next));
    if (now === null || Math.abs(now) <= SCALE) return "\u00a0";
    return t().soundsLike(noteName(Math.round((target()?.midi ?? 0) + now / 100)));
  };
  const name = (i: number) => {
    const open = strings[i];
    return open ? openName(open) : "";
  };
  const place = () => 50 + (50 * Math.max(-SCALE, Math.min(SCALE, cents() ?? 0))) / SCALE;

  return (
    <main class="stage" classList={{ right: good() }}>
      <header>
        <Icon name="fork" />
        <IconButton icon="close" label={t().back} onClick={props.onBack} />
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
        <div class="tuning-strings">
          <For each={strings.map((_, i) => i).toReversed()}>
            {(i) => (
              <button
                type="button"
                aria-pressed={i === string()}
                aria-label={`${t().string(name(i), stringNumber(tuning(), i))}${tuned().includes(i) ? " ✓" : ""}`}
                style={{ "--thick": `${thickness(i, strings.length)}px` }}
                onClick={() => go(i)}
              >
                <span>{t().ordinal(stringNumber(tuning(), i))}</span>
                <i />
                <span>{name(i)}</span>
                <Show when={tuned().includes(i)} fallback={<span />}>
                  <Icon name="check" />
                </Show>
              </button>
            )}
          </For>
        </div>
      </section>
      <footer>
        <Level input={input} gate={QUIET} />
      </footer>
    </main>
  );
}
