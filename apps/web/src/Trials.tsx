import { encodeWav, type HeardNote } from "@bassup/audio";
import { exerciseLibrary, type Trial, type TrialStep, trialLibrary } from "@bassup/content";
import { hzToMidi, type TempoResult } from "@bassup/core";
import { createSignal, For, lazy, Match, onCleanup, Show, Switch } from "solid-js";
import { speak } from "./cues.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { isPlayable } from "./plan.ts";
import { BUILD, platform } from "./platform.ts";
import { settings, t, tuning } from "./settings.ts";
import { Tempo } from "./Tempo.tsx";

/** Only who uses the camera loads it. */
const CameraTrial = lazy(async () => ({
  default: (await import("./CameraTrial.tsx")).CameraTrial,
}));

/** Longest recording, in seconds. A trial has to fit. */
export const TRIAL_SECONDS = 420;
/** Time to read what to do. */
const INTRO = 6000;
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
  if (step.kind === "camera") return CAMERA_SETUP + step.positions.length * CAMERA_NOTE;
  return step.runs * AROUND_SERIES;
}

const minutesOf = ({ steps }: Trial) =>
  Math.ceil(steps.reduce((sum, step) => sum + INTRO / 1000 + secondsOf(step), 0) / 60);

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

/** One step after another, without touching the screen. */
export function TrialRun(props: {
  trial: Trial;
  listening: Listening;
  onFinish: (report: TrialReport) => void;
}) {
  const { trial, listening } = props;
  const { input, noise, loudness } = listening;
  const steps = trial.steps.filter(canPlay);
  const results: Record<string, unknown>[] = [];
  const [index, setIndex] = createSignal(0);
  const [phase, setPhase] = createSignal<"intro" | "on">("intro");
  const [left, setLeft] = createSignal(0);
  const step = () => steps[index()] as TrialStep;
  let cancel = () => {};
  let video: Blob | null = null;
  /** Ended in the middle of a step. */
  let stopped = false;
  let finished = false;
  onCleanup(() => cancel());

  function intro(at: number) {
    cancel();
    if (at >= steps.length) return void finish();
    setIndex(at);
    setPhase("intro");
    let stopVoice = () => {};
    if (settings.voice) {
      stopVoice = speak(step().say[settings.language], settings.language, () => {});
    }
    let stopWaiting = () => {};
    const timer = setTimeout(() => {
      stopWaiting = whenStill(listening, begin);
    }, INTRO);
    cancel = () => {
      clearTimeout(timer);
      stopVoice();
      stopWaiting();
    };
  }

  /** What was measured in a step. The recording shares its clock. */
  function keep(more: Record<string, unknown>) {
    results.push({ step: step().id, gate: round(loudness().gate, 4), ...more });
  }

  function begin() {
    const now = step();
    setPhase("on");
    if (now.kind !== "play") {
      cancel = () => {};
      return;
    }
    const from = input.now();
    const notes: number[][] = [];
    const stopNotes = input.onNote((note: HeardNote) => {
      notes.push([
        round(note.attack - from, 2),
        round(hzToMidi(note.hz, tuning().a4Hz), 2),
        round(note.level, 3),
        round(note.clarity, 2),
      ]);
    });
    setLeft(now.seconds);
    const timer = setInterval(() => {
      const rest = now.seconds - (input.now() - from);
      setLeft(Math.max(0, Math.ceil(rest)));
      if (rest > 0) return;
      cancel();
      keep({ from: round(from, 2), expected: now.expected, heard: notes.length, notes });
      intro(index() + 1);
    }, 200);
    cancel = () => {
      clearInterval(timer);
      stopNotes();
    };
  }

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
    intro(index() + 1);
  }

  async function finish() {
    if (finished) return;
    finished = true;
    cancel();
    if (runs.length > 0) keep({ runs: runs.splice(0) });
    const report = input.report();
    const recording = await input.recording();
    props.onFinish({
      trial,
      data: {
        test: trial.id,
        version: trial.version,
        platform: platform(),
        build: BUILD,
        complete: results.length === steps.length && !stopped,
        tuning: settings.tuningId,
        strings: tuning().strings.length,
        noise: round(noise.noise, 5),
        playing: round(loudness().playing, 3),
        ...report,
        userAgent: navigator.userAgent,
        steps: results,
      },
      video,
      wav: recording
        ? new Blob([encodeWav(recording.samples, recording.sampleRate)], { type: "audio/wav" })
        : null,
    });
  }

  const camera = () => {
    const now = step();
    return phase() === "on" && now.kind === "camera" ? now : undefined;
  };
  const series = () => {
    const now = step();
    return phase() === "on" && now.kind === "series" ? now : undefined;
  };
  intro(0);

  return (
    <Switch
      fallback={
        <main class="stage">
          <header>
            <span>{t().step(index() + 1, steps.length)}</span>
            <button type="button" onClick={finish}>
              {t().stop}
            </button>
          </header>
          <section class="prompt" aria-live="polite">
            <p class="string-name">{phase() === "intro" ? t().getReady : t().now}</p>
            <h1 class="small">{step().say[settings.language]}</h1>
            <p class="feedback">{phase() === "on" ? t().seconds(left()) : "\u00a0"}</p>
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
            onFinish={(data, film) => {
              video = film;
              keep(data);
              intro(index() + 1);
            }}
            onStop={(data, film) => {
              video = film;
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
                limit={{ ms: Number.POSITIVE_INFINITY, answers: now.runs }}
                onLimit={endSeries}
                onFinish={finish}
                trial={{ say: now.say[settings.language], onRun }}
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
  const url = wav && URL.createObjectURL(wav);
  const videoUrl = video && URL.createObjectURL(video);
  const file = `bassup-${trial.id}-${platform()}-${settings.tuningId}`;
  onCleanup(() => {
    if (url) URL.revokeObjectURL(url);
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  });
  // One step per line: short enough to paste in a chat.
  const text = () =>
    JSON.stringify({ ...data, ...(comment().trim() && { comment: comment().trim() }) }, null, 1)
      .replace(/\n {3,}/g, " ")
      .replace(/\n {2}\}/g, " }");
  return (
    <main class="setup">
      <h1>{t().testDone}</h1>
      <p>{t().trialShare}</p>
      <label class="comment">
        {t().trialComment}
        <textarea rows="3" value={comment()} onInput={(e) => setComment(e.currentTarget.value)} />
      </label>
      <div class="actions">
        <button
          type="button"
          class="primary"
          onClick={async () => {
            await navigator.clipboard.writeText(text());
            markDone(trial);
            setCopied(true);
          }}
        >
          {copied() ? t().copied : t().copy}
        </button>
        <Show when={url}>
          {(href) => (
            <a class="button" href={href()} download={`${file}.wav`}>
              {t().download}
            </a>
          )}
        </Show>
        <Show when={videoUrl}>
          {(href) => (
            <a
              class="button"
              href={href()}
              download={`${file}.${video?.type.includes("mp4") ? "mp4" : "webm"}`}
            >
              {t().downloadVideo}
            </a>
          )}
        </Show>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
        <small>{t().testPrivate}</small>
      </div>
      <pre>{text()}</pre>
    </main>
  );
}
