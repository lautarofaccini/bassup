import { placesOf } from "@bassup/core";
import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { sight } from "./camera.ts";
import { createCues } from "./cues.ts";
import { type Film, startFilm } from "./film.ts";
import { IconButton } from "./icons.tsx";
import { backingBar, chordName, type JamPlan } from "./jam.ts";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { JAM_SECONDS } from "./lengths.ts";
import type { Listening } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { SightView } from "./SightView.tsx";
import { instrument, settings, t, tuning } from "./settings.ts";
import { barSeconds, type Take } from "./take.ts";

const BEATS = 4;
/** Before the count, in seconds. */
const LEAD = 0.6;
/** What sounds is prepared this long before, in seconds. */
const AHEAD = 1.5;
const EVERY_MS = 200;
/** Nothing played for this long: it ended. In seconds. */
const SILENCE = 20;
const GUIDE_FRETS = 12;

/** The neck is in sight for this long before it starts, in milliseconds. */
const STEADY = 1200;

interface JamProps {
  plan: JamPlan;
  listening: Listening;
  onFinish: (take: Take | null) => void;
  /** In a test it ends by itself, and the input keeps the latest sound. */
  seconds?: number;
}

/** With the camera on, it starts once it sees the neck: what it did not see is lost. */
export function Jam(props: JamProps) {
  const [isReady, setIsReady] = createSignal(!settings.camera || props.seconds !== undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    const state = sight()?.state();
    clearTimeout(timer);
    if (isReady()) return;
    if (!settings.camera || state === "failed") setIsReady(true);
    else if (state === "ready") timer = setTimeout(() => setIsReady(true), STEADY);
  });
  onCleanup(() => clearTimeout(timer));
  return (
    <Show
      when={isReady()}
      fallback={<CameraWait onStop={() => props.onFinish(null)} onStart={() => setIsReady(true)} />}
    >
      <Playing {...props} />
    </Show>
  );
}

/** Until it finds the neck. */
export function CameraWait(props: { onStart: () => void; onStop: () => void }) {
  return (
    <main class="stage jam">
      <header>
        <span>{t().camera}</span>
        <IconButton icon="close" label={t().stop} onClick={() => props.onStop()} />
      </header>
      <section class="prompt">
        <Show when={sight()} keyed fallback={<p role="status">{t().openingCamera}</p>}>
          {(now) => <SightView sight={now} />}
        </Show>
        <p class="status">{t().showNeck}</p>
        <button type="button" class="primary" onClick={() => props.onStart()}>
          {t().startNow}
        </button>
      </section>
      <footer />
    </main>
  );
}

/** Plays the backing and records the bass until the player ends. */
function Playing(props: JamProps) {
  const { plan, listening } = props;
  const { input } = listening;
  const { bpm, progression, tonic } = plan;
  const cues = createCues();
  onCleanup(cues.close);
  const beat = 60 / bpm;
  const bar = barSeconds(bpm);
  const lead = LEAD + BEATS * beat;
  /** Whole bars that fit in the recording. */
  const longest = Math.floor(((props.seconds ?? JAM_SECONDS) - lead - beat) / bar);

  if (!props.seconds) input.record(true);
  const recordedFrom = input.now();
  const [isEnding, setIsEnding] = createSignal(false);
  /** The camera may take longer to open than who does not wait for it. */
  let endFilm: (() => Promise<Film | null>) | null = null;
  createEffect(() => {
    const picture = sight();
    const stream = picture?.state() !== "opening" && picture?.video.srcObject;
    if (endFilm || isEnding() || !(stream instanceof MediaStream)) return;
    try {
      endFilm = startFilm(stream, input.stream, input.now);
    } catch (error) {
      console.warn(error); // The tablature does not need it.
    }
  });
  onCleanup(() => void endFilm?.());

  const first = cues.now() + lead;
  for (let i = 0; i < BEATS; i++) cues.click(LEAD + i * beat, i === 0 ? "accent" : "count");

  /** Bars since the first one, with their fraction. Negative during the count. */
  const [at, setAt] = createSignal(-1);
  let ready = 0;
  const firstBeat = input.now() + lead;
  let lastNote = firstBeat;
  let hasPlayed = false;
  onCleanup(
    input.onNote(({ attack }) => {
      if (attack < firstBeat) return;
      hasPlayed = true;
      lastNote = attack;
    }),
  );

  const chordAt = (index: number) => progression?.chords[index % progression.chords.length];
  function prepare() {
    const now = cues.now();
    while (ready < longest && first + ready * bar < now + AHEAD) {
      const wait = first + ready * bar - now;
      const chord = chordAt(ready);
      if (wait > 0) {
        if (chord) cues.strum(backingBar(tonic, chord, bpm), settings.a4Hz, wait);
        if (plan.click) {
          for (let i = 0; i < BEATS; i++) cues.click(wait + i * beat, i === 0 ? "count" : "soft");
        }
      }
      ready++;
    }
    const isOver = now > first + longest * bar;
    if (isOver || (hasPlayed && input.now() - lastNote > SILENCE)) void finish();
  }
  const timer = setInterval(prepare, EVERY_MS);
  prepare();
  let frame = 0;
  const follow = () => {
    setAt((cues.now() - first) / bar);
    frame = requestAnimationFrame(follow);
  };
  follow();
  function halt() {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    cues.silence();
  }
  onCleanup(halt);

  async function finish() {
    if (isEnding()) return;
    setIsEnding(true);
    halt();
    const to = input.now();
    if (!props.seconds) input.record(false);
    const film = (await endFilm?.()) ?? null;
    const { inputLatencyMs } = input.report();
    const recording = await (props.seconds ? input.sound(recordedFrom, to) : input.recording());
    if (!recording || !hasPlayed) return props.onFinish(null);
    const frames = sight()?.frames(recordedFrom) ?? [];
    props.onFinish({
      samples: Float32Array.from(recording.samples),
      sampleRate: recording.sampleRate,
      bpm,
      lead,
      gate: listening.loudness().gate,
      suppressed: listening.noise.noise === 0,
      delay: cues.latency() + (inputLatencyMs ?? 0) / 1000,
      hasCamera: sight() !== null,
      film: film && { ...film, from: film.from - recordedFrom },
      frames: frames.map((each) => ({ ...each, at: each.at - recordedFrom })),
    });
  }
  onToggle(() => void finish());

  const now = () => Math.max(0, Math.floor(at()));
  const left = () => {
    const seconds = Math.max(0, Math.round((longest - Math.max(0, at())) * bar));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
  const chords = () => {
    const [current, next] = [chordAt(now()), chordAt(now() + 1)];
    return current && next && [chordName(tonic, current), chordName(tonic, next)];
  };
  const guide = placesOf(instrument(), tuning(), tonic, plan.guide, GUIDE_FRETS);
  const title = () => {
    if (at() < 0) return String(BEATS + Math.floor(at() * BEATS) + 1);
    return chords()?.[0] ?? t().improvising;
  };
  return (
    <main class="stage jam">
      <header>
        <span>
          {bpm} BPM · {t().bar(now() + 1)} · {left()}
        </span>
        <IconButton
          icon="stop"
          class="primary"
          label={t().finishTake}
          disabled={isEnding()}
          onClick={() => void finish()}
        />
      </header>
      <section class="prompt">
        <h1 classList={{ small: !progression && at() >= 0 }}>{at() < -1 ? "\u00a0" : title()}</h1>
        <Show when={chords()}>
          {(names) => <p class="status">{t().nextChord(names()[1] ?? "")}</p>}
        </Show>
        <ol class="beats" aria-hidden="true">
          {Array.from({ length: BEATS }, (_, i) => (
            <li classList={{ on: Math.floor((((at() % 1) + 1) % 1) * BEATS) === i }} />
          ))}
        </ol>
        <Show when={guide.length > 0}>
          <Neck
            at={guide.filter(({ semitones }) => semitones === 0)}
            around={guide.filter(({ semitones }) => semitones !== 0)}
          />
        </Show>
      </section>
      <footer>
        <Level input={input} gate={listening.loudness().gate} />
      </footer>
    </main>
  );
}
