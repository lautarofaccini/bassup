import { encodeWav, type HeardNote } from "@bassup/audio";
import { exerciseLibrary, type Trial, type TrialStep, trialLibrary } from "@bassup/content";
import {
  createGestures,
  type Gesture,
  hzToMidi,
  pitchClassOf,
  type TempoResult,
} from "@bassup/core";
import type { HandsFrame } from "@bassup/vision/move";
import { createSignal, For, lazy, Match, onCleanup, Show, Switch } from "solid-js";
import type { Film } from "./CameraTrial.tsx";
import { createCues, speak } from "./cues.ts";
import { Example, ExamplePlaces, rangeOf } from "./Example.tsx";
import { timestamp } from "./files.ts";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { noteName } from "./names.ts";
import { isPlayable } from "./plan.ts";
import { BUILD, platform } from "./platform.ts";
import { SaveFiles } from "./SaveFiles.tsx";
import { settings, t, tuning } from "./settings.ts";
import { Tempo } from "./Tempo.tsx";
import { addSight, recognizeSound } from "./techniques.ts";

/** Only who uses the camera loads it. */
const CameraTrial = lazy(async () => ({
  default: (await import("./CameraTrial.tsx")).CameraTrial,
}));

/** Longest recording, in seconds. A trial has to fit. */
export const TRIAL_SECONDS = 600;
/** Letters that are read in a second. */
const READING = 15;
const SHORTEST_READING = 2500;
/** Explanation, example and count of a part, in seconds. */
const INTRO = 13;
/** Beats and seconds before a part starts. */
const COUNT = 3;
const COUNT_BEAT = 0.8;
/** Without a sound for this long, the player is not there or is not heard. */
const NOBODY_MS = 15_000;
/** Once the notes were heard, this long in silence ends the part. */
const CALM_MS = 3000;
/** Plucks from before a pause do not end it, in seconds. */
const PAUSE_DEAF = 0.5;
/** The microphone hears the last click of the count this late, in seconds. */
const CLICK_ECHO = 0.6;
/** What was recognized stays on the screen this long. */
const RESULT_MS = 3000;
/** Count and result around a series, in seconds. */
const AROUND_SERIES = 14;
/** To place the camera and mark the neck, and for each note, in seconds. */
const CAMERA_SETUP = 60;
const CAMERA_NOTE = 6;
const KEY = "bassup.trials";

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function sent(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

const isDone = ({ id, version }: Trial) => sent()[id] === version;

function markDone({ id, version }: Trial) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...sent(), [id]: version }));
  } catch {}
}

const exerciseOf = (step: TrialStep) =>
  step.kind === "series" ? exerciseLibrary.find(({ id }) => id === step.exercise) : undefined;

/** With the strings and the zone of the player, some exercises may not fit. */
const canPlay = (step: TrialStep) => {
  const exercise = exerciseOf(step);
  return !exercise || isPlayable(exercise);
};

function secondsOf(step: TrialStep) {
  if (step.kind === "play") return step.seconds;
  if (step.kind === "film") return CAMERA_SETUP;
  if (step.kind === "camera") return CAMERA_SETUP + step.positions.length * CAMERA_NOTE;
  return step.runs * AROUND_SERIES;
}

const minutesOf = ({ steps }: Trial) =>
  Math.ceil(steps.reduce((sum, step) => sum + INTRO + secondsOf(step), 0) / 60);

/** One part alone, with the camera if the trial films. */
const only = (trial: Trial, step: TrialStep): Trial => ({
  ...trial,
  steps: trial.steps.filter((each) => each === step || each.kind === "film"),
});

/** What the app needs to measure now. */
export function Trials(props: {
  onStart: (trial: Trial) => void;
  onAmpTest: () => void;
  onBack: () => void;
}) {
  return (
    <main class="setup">
      <h1>{t().trials}</h1>
      <p>{t().trialsHint}</p>
      <For each={trialLibrary}>
        {(trial) => (
          <div class="actions">
            <button
              type="button"
              classList={{ primary: !isDone(trial) }}
              onClick={() => props.onStart(trial)}
            >
              {trial.name[settings.language]}
            </button>
            <small>
              {t().minutes(minutesOf(trial))}
              {isDone(trial) ? ` · ${t().done}` : ""}
            </small>
            <Show when={trial.steps.filter(canPlay).length > 1}>
              <details>
                <summary>{t().choosePart}</summary>
                <div class="toggles">
                  <For each={trial.steps.filter((step) => canPlay(step) && step.kind !== "film")}>
                    {(step) => (
                      <button type="button" onClick={() => props.onStart(only(trial, step))}>
                        {step.name[settings.language]}
                      </button>
                    )}
                  </For>
                </div>
              </details>
            </Show>
          </div>
        )}
      </For>
      <div class="actions">
        <button type="button" onClick={() => props.onAmpTest()}>
          {t().ampTest}
        </button>
        <small>{t().ampTestHint}</small>
      </div>
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}

export interface TrialReport {
  readonly trial: Trial;
  readonly data: Readonly<Record<string, unknown>>;
  readonly wav: Blob | null;
  readonly video: Blob | null;
}

type RunPhase = "read" | "example" | "still" | "count" | "on" | "result" | "paused";

/** One step after another, without touching the screen. */
export function TrialRun(props: {
  trial: Trial;
  listening: Listening;
  onFinish: (report: TrialReport) => void;
}) {
  const { trial, listening } = props;
  const { input, noise, loudness } = listening;
  const steps = trial.steps.filter(canPlay);
  const asked = trialLibrary.find(({ id }) => id === trial.id)?.steps.filter(canPlay) ?? steps;
  /** By step: the latest time that it was played. */
  const results = new Map<string, Record<string, unknown>>();
  const [index, setIndex] = createSignal(0);
  const [phase, setPhase] = createSignal<RunPhase>("read");
  const [left, setLeft] = createSignal<number | null>(null);
  const [heard, setHeard] = createSignal(0);
  const [wrong, setWrong] = createSignal<string | null>(null);
  /** It stopped by itself because nothing sounded. */
  const [missed, setMissed] = createSignal(false);
  const [film, setFilm] = createSignal<Film | null>(null);
  /** Null while it is being worked out. */
  const [found, setFound] = createSignal<readonly string[] | null>(null);
  const step = () => steps[index()] as TrialStep;
  const cues = createCues();
  let cancel = () => {};
  let video: Blob | null = null;
  /** Ended in the middle of a step. */
  let stopped = false;
  let finished = false;
  /** Moment and length of each pause: the recording leaves them out. */
  const pauses: number[][] = [];
  let pausedAt: number | null = null;
  onCleanup(() => {
    cancel();
    cues.close();
    film()?.close();
  });

  /** Nobody is recorded during a pause. */
  function hold(on: boolean) {
    if (on === (pausedAt !== null)) return;
    input.record(!on);
    film()?.hold(on);
    if (pausedAt !== null) {
      pauses.push([round(pausedAt, 2), round(input.now() - pausedAt, 2)]);
    }
    pausedAt = on ? input.now() : null;
  }

  function goTo(at: number) {
    cancel();
    cancel = () => {};
    cues.silence();
    hold(false);
    runs.length = 0;
    // The camera is already there when its part is asked again.
    if (steps[at]?.kind === "film" && film()) return void goTo(at + 1);
    if (at >= steps.length) return void finish();
    setIndex(at);
    setHeard(0);
    setWrong(null);
    setLeft(null);
    setMissed(false);
    setPhase("read");
    let voiced = !settings.voice;
    let read = false;
    const next = () => {
      if (voiced && read) showExample();
    };
    const text = step().say[settings.language];
    const stopVoice = settings.voice
      ? speak(text, settings.language, () => {
          voiced = true;
          next();
        })
      : () => {};
    const timer = setTimeout(
      () => {
        read = true;
        next();
      },
      Math.max(SHORTEST_READING, (1000 * text.length) / READING),
    );
    cancel = () => {
      clearTimeout(timer);
      stopVoice();
    };
  }

  function showExample() {
    cancel = () => {};
    // A series plays its own.
    if (step().kind === "play") setPhase("example");
    else begin();
  }

  /** The strings have to be still, and then it counts. */
  function getReady() {
    setPhase("still");
    cancel = whenStill(listening, () => {
      setPhase("count");
      setLeft(COUNT);
      for (let beat = 0; beat < COUNT; beat++) cues.click(0.05 + beat * COUNT_BEAT, "count");
      cues.click(0.05 + COUNT * COUNT_BEAT, "accent");
      const timer = setInterval(() => {
        const rest = (left() ?? 0) - 1;
        setLeft(rest);
        if (rest > 0) return;
        cancel();
        begin();
      }, 1000 * COUNT_BEAT);
      cancel = () => clearInterval(timer);
    });
  }

  /** What was measured in a step. The recording shares its clock, without the pauses. */
  function keep(more: Record<string, unknown>) {
    const { id } = step();
    results.set(id, { step: id, gate: round(loudness().gate, 4), ...more });
  }

  function begin() {
    const now = step();
    setPhase("on");
    setLeft(null);
    if (now.kind !== "play") {
      cancel = () => {};
      return;
    }
    const range = rangeOf(now.example);
    const from = input.now();
    const waiting = performance.now();
    /** The time counts from the first sound: nobody has to hurry. */
    let started = 0;
    let lastSound = 0;
    const notes: number[][] = [];
    const gestures = now.orders ? createGestures(tuning()) : null;
    const orders: Gesture[] = [];
    const frames: HandsFrame[] = [];
    const stopFilm = film()?.watch((frame) => frames.push({ ...frame, at: frame.at - from }));
    const stopNotes = input.onNote((note: HeardNote) => {
      if (note.attack - from < CLICK_ECHO && note.level < loudness().gate) return;
      const pitch = hzToMidi(note.hz, tuning().a4Hz);
      notes.push([
        round(note.attack - from, 2),
        round(pitch, 2),
        round(note.level, 3),
        round(note.clarity, 2),
      ]);
      setHeard(notes.length);
      const midi = Math.round(pitch);
      const order = gestures?.(midi, note.attack);
      if (order) orders.push(order);
      const isRight =
        !range ||
        (midi >= range[0] && midi <= range[1]) ||
        pitchClassOf(midi) === pitchClassOf(range[0]);
      setWrong(isRight ? null : t().playedInstead(noteName(midi), noteName(range[0])));
    });
    const stopLevels = input.onLevel((level) => {
      if (level < loudness().gate || (!started && input.now() - from < CLICK_ECHO)) return;
      lastSound = performance.now();
      started ||= lastSound;
    });
    const timer = setInterval(() => {
      const at = performance.now();
      if (!started) {
        if (at - waiting < NOBODY_MS) return;
        pause();
        setMissed(true);
        return;
      }
      const rest = now.seconds - (at - started) / 1000;
      setLeft(Math.max(0, Math.ceil(rest)));
      const isOver = notes.length >= now.expected && at - lastSound > CALM_MS;
      if (rest > 0 && !isOver) return;
      keep({
        from: round(from, 2),
        expected: now.expected,
        heard: notes.length,
        notes,
        ...(gestures && { orders }),
      });
      if (gestures) showFound(orders.map((order) => t().gestureNames[order]));
      else if (now.example.some(({ how }) => how !== "pluck")) void showResult(from, notes, frames);
      else goTo(index() + 1);
    }, 200);
    cancel = () => {
      stopFilm?.();
      clearInterval(timer);
      stopNotes();
      stopLevels();
    };
  }

  /** Time to read what it recognized, and on to the next part. */
  function showFound(names: readonly string[]) {
    cancel();
    setLeft(null);
    setWrong(null);
    setFound(names);
    setPhase("result");
    const timer = setTimeout(() => goTo(index() + 1), RESULT_MS);
    cancel = () => clearTimeout(timer);
  }

  /** What it recognized in the part that just ended. */
  async function showResult(from: number, notes: number[][], frames: HandsFrame[]) {
    cancel();
    let isOver = false;
    cancel = () => {
      isOver = true;
    };
    setFound(null);
    setLeft(null);
    setWrong(null);
    setPhase("result");
    const result = results.get(step().id);
    const heard = await recognizeSound(listening, from).catch((error) => {
      console.error(error);
      return null;
    });
    const plucks = notes.map(([at = 0, pitch = 0]) => ({ at, pitch }));
    const all = heard && addSight(heard, plucks, frames);
    if (result && all) {
      result.techniques = all.map(({ technique, at, from: low, to, heard: sound, seen }) => [
        technique,
        round(at, 2),
        round(low, 1),
        round(to, 1),
        ...(film() ? [sound, seen] : []),
      ]);
      if (film())
        result.withHand = `${frames.filter(({ hands }) => hands.length > 0).length}/${frames.length}`;
    }
    if (isOver) return;
    showFound((all ?? []).map(({ technique }) => t().techniques[technique]));
  }

  function pause() {
    cancel();
    cues.silence();
    hold(true);
    setWrong(null);
    setLeft(null);
    setPhase("paused");
    const from = input.now() + PAUSE_DEAF;
    cancel = input.onNote(({ attack }) => {
      if (attack > from) goTo(index());
    });
  }
  /** Series and camera have a pause of their own. */
  const isOwn = () => phase() === "on" && step().kind !== "play";
  const toggle = () => (phase() === "paused" ? goTo(index()) : pause());
  onToggle(() => {
    if (!isOwn()) toggle();
  });

  const runs: Record<string, unknown>[] = [];
  function onRun(run: TempoResult, bpm: number) {
    runs.push({
      until: round(input.now(), 2),
      bpm,
      right: `${run.right}/${run.notes.length}`,
      extra: run.extra,
      spreadMs: run.spreadMs,
      driftMs: run.driftMs,
      offsetMs: Math.round(1000 * run.offset),
      clean: run.clean,
      late: run.notes.map(({ lateMs }) => lateMs),
    });
  }
  function endSeries() {
    keep({ runs: runs.splice(0) });
    goTo(index() + 1);
  }

  async function finish() {
    if (finished) return;
    finished = true;
    cancel();
    if (runs.length > 0) {
      stopped = true;
      keep({ runs: runs.splice(0) });
    }
    const filmed = film();
    if (filmed) {
      const { data, film: recorded } = await filmed.finish();
      video = recorded;
      const { id } = trial.steps.find(({ kind }) => kind === "film") as TrialStep;
      results.set(id, { step: id, ...data });
    }
    const report = input.report();
    const recording = await input.recording();
    props.onFinish({
      trial,
      data: {
        test: trial.id,
        version: trial.version,
        platform: platform(),
        build: BUILD,
        complete: asked.every(({ id }) => results.has(id)) && !stopped,
        tuning: settings.tuningId,
        strings: tuning().strings.length,
        noise: round(noise.noise, 5),
        playing: round(loudness().playing, 3),
        ...report,
        userAgent: navigator.userAgent,
        ...(pauses.length > 0 && { pauses }),
        steps: [...results.values()],
      },
      video,
      wav: recording
        ? new Blob([encodeWav(recording.samples, recording.sampleRate)], { type: "audio/wav" })
        : null,
    });
  }

  const camera = () => {
    const now = step();
    return phase() === "on" && (now.kind === "camera" || now.kind === "film") ? now : undefined;
  };
  const series = () => {
    const now = step();
    return phase() === "on" && now.kind === "series" ? now : undefined;
  };
  const example = () => {
    const now = step();
    return now.kind === "play" ? now.example : undefined;
  };
  const status = () => {
    if (phase() === "count") return String(left() ?? "");
    const texts = {
      read: t().read,
      example: t().example,
      still: t().getReady,
      on: t().now,
      result: t().recognized,
      paused: t().paused,
    };
    return texts[phase() as keyof typeof texts];
  };
  const feedback = () => {
    if (phase() === "paused") return missed() ? t().notHeardPart : t().pausedHint;
    if (phase() === "still") return t().mute;
    if (phase() === "result") {
      const all = found();
      if (!all) return t().recognizing;
      const counts = Map.groupBy(all, (name) => name);
      return all.length === 0
        ? t().nothingFound
        : [...counts].map(([name, { length }]) => `${name} ×${length}`).join(" · ");
    }
    if (phase() !== "on") return "\u00a0";
    const seconds = left();
    return (
      wrong() ??
      (seconds === null ? "\u00a0" : `${t().heardNotes(heard())} · ${t().seconds(seconds)}`)
    );
  };
  const filmView = (
    <Show when={step().kind !== "film" && film()}>
      {(now) => (
        <div class="view little" style={{ "--ratio": now().ratio }}>
          {now().video}
        </div>
      )}
    </Show>
  );
  const partButtons = () => (
    <>
      <button type="button" onClick={() => goTo(index())}>
        {t().repeatPart}
      </button>
      <Show when={steps.length > 1}>
        <button type="button" onClick={() => goTo(index() + 1)}>
          {t().skipPart}
        </button>
      </Show>
    </>
  );
  goTo(0);

  return (
    <Switch
      fallback={
        <main
          class="stage trial"
          classList={{
            go: phase() === "on",
            resting: phase() === "paused",
            mistake: wrong() !== null,
          }}
        >
          <header>
            <span>{t().step(index() + 1, steps.length)}</span>
            <div class="toggles">
              <button type="button" onClick={toggle}>
                {phase() === "paused" ? t().resume : t().pause}
              </button>
              {partButtons()}
              <button type="button" onClick={finish}>
                {t().stop}
              </button>
            </div>
          </header>
          <section class="prompt" aria-live="polite">
            <p class="status">{status()}</p>
            <h1 class="small">{step().say[settings.language]}</h1>
            <p class="feedback">{feedback()}</p>
            <Show when={example()}>
              {(notes) => (
                <Show
                  when={phase() === "example"}
                  fallback={
                    <>
                      <p class="move">{"\u00a0"}</p>
                      <ExamplePlaces notes={notes()} />
                    </>
                  }
                >
                  <Example notes={notes()} onDone={getReady} />
                </Show>
              )}
            </Show>
            {filmView}
          </section>
          <footer>
            <Level input={input} gate={loudness().gate} />
          </footer>
        </main>
      }
    >
      <Match when={camera()} keyed>
        {(now) => (
          <CameraTrial
            step={now}
            listening={listening}
            onPause={hold}
            onReady={(ready) => {
              setFilm(ready);
              goTo(index() + 1);
            }}
            onFinish={(data, recorded) => {
              video = recorded;
              keep(data);
              goTo(index() + 1);
            }}
            onStop={(data, recorded) => {
              video = recorded;
              stopped = true;
              if (data) keep(data);
              void finish();
            }}
          />
        )}
      </Match>
      <Match when={series()} keyed>
        {(now) => (
          <Show when={exerciseOf(now)} keyed>
            {(exercise) => (
              <Tempo
                exercise={exercise}
                listening={listening}
                past={{ passed: false, skills: new Map(), lastStep: null, runs: [] }}
                limit={{ ms: Number.POSITIVE_INFINITY, answers: now.runs, early: false }}
                onLimit={endSeries}
                onFinish={finish}
                trial={{
                  say: now.say[settings.language],
                  rings: now.rings,
                  onRun,
                  onPause: hold,
                  buttons: partButtons,
                }}
              />
            )}
          </Show>
        )}
      </Match>
    </Switch>
  );
}

export function TrialSummary(props: { report: TrialReport; onBack: () => void }) {
  const { trial, data, wav, video } = props.report;
  const [comment, setComment] = createSignal("");
  const [copied, setCopied] = createSignal(false);
  const file = `bassup-${trial.id}-${platform()}-${settings.tuningId}-${timestamp()}`;
  const done = () => {
    if (data.complete) markDone(trial);
  };
  // One step per line: short enough to paste in a chat.
  const text = () =>
    JSON.stringify({ ...data, ...(comment().trim() && { comment: comment().trim() }) }, null, 1)
      .replace(/\n {3,}/g, " ")
      .replace(/\n {2}\}/g, " }");
  const files = () => [
    { name: `${file}.txt`, blob: new Blob([text()], { type: "text/plain" }) },
    ...(wav ? [{ name: `${file}.wav`, blob: wav }] : []),
    ...(video
      ? [{ name: `${file}.${video.type.includes("mp4") ? "mp4" : "webm"}`, blob: video }]
      : []),
  ];
  return (
    <main class="setup">
      <h1>{t().testDone}</h1>
      <p>{t().trialShare}</p>
      <label class="comment">
        {t().trialComment}
        <textarea rows="3" value={comment()} onInput={(e) => setComment(e.currentTarget.value)} />
      </label>
      <div class="actions">
        <SaveFiles files={files} onSaved={done} />
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(text());
            done();
            setCopied(true);
          }}
        >
          {copied() ? t().copied : t().copy}
        </button>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
        <small>{t().testPrivate}</small>
      </div>
      <pre>{text()}</pre>
    </main>
  );
}
