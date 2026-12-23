import { type HeardNote, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  CLEAN_RUNS,
  createGestures,
  exerciseSteps,
  FASTEST_BPM,
  gridOf,
  hzToMidi,
  judgeTempo,
  nextTempo,
  SLOWEST_BPM,
  seriesOf,
  type TempoResult,
  tempoAfter,
} from "@bassup/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { createCues } from "./cues.ts";
import { HelpButton } from "./Help.tsx";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { stepTitle } from "./names.ts";
import { type Past, startSession } from "./progress.ts";
import { createClock, type Limit, type Result } from "./questions.ts";
import { Series, seriesHeading, seriesHint } from "./Series.tsx";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";

const COUNT_IN = 4;
/** Seconds to get the hands ready before the count. */
const LEAD = 0.4;
/** After the last beat, for the latest note to arrive. */
const LAST_NOTE = 0.8;
/** Time to read the result. */
const RESULT = 4000;
/** Runs without a sound before it waits for the player. */
const SILENT_RUNS = 2;
/** Failed tries before it goes on to the next series. */
const TRIES = 3;
/** Faster or slower than this from start to end is worth telling, in ms. */
const DRIFT = 40;

type Phase = "ready" | "count" | "run" | "result" | "paused";

export interface TempoSummaryData {
  readonly bpm: number;
  readonly runs: number;
  readonly clean: number;
}

/** Series with a metronome. Nothing is corrected until the end of each one. */
export function Tempo(props: {
  exercise: Exercise;
  listening: Listening;
  past: Past;
  limit?: Limit | undefined;
  onLimit?: (result: Result) => void;
  /** Repeats the same series to measure it, and saves nothing as progress. */
  trial?: { readonly say: string; readonly onRun: (run: TempoResult, bpm: number) => void };
  onFinish: (summary: TempoSummaryData, result: Result) => void;
}) {
  const { exercise, listening, past } = props;
  const { input } = listening;
  const tuned = tuning();
  const { bpm: firstBpm, notesPerBeat } = exercise.tempo ?? { bpm: 60, notesPerBeat: 1 };
  const all = seriesOf(exerciseSteps(exercise, instrument(), tuned, neckOptions(exercise)));
  const session = props.trial ? null : startSession(exercise, listening);
  onCleanup(() => session?.end());
  const clock = createClock();
  const answers: boolean[] = [];
  const outcome = (): Result => ({ progress: new Map(), answers, ms: clock.tick() });
  const cues = createCues();
  onCleanup(cues.close);
  const gestures = settings.bassControl ? createGestures(tuned) : null;

  const [level, setLevel] = createSignal(tempoAfter(firstBpm, past.runs));
  const [index, setIndex] = createSignal(past.runs.length % Math.max(1, all.length));
  const series = () => all[index()] ?? [];
  const grid = () => gridOf(series(), 4 * notesPerBeat);
  const [phase, setPhase] = createSignal<Phase>("ready");
  /** Beat of the count or place of the series that is on now. */
  const [current, setCurrent] = createSignal(0);
  const [result, setResult] = createSignal<TempoResult | null>(null);
  const [totals, setTotals] = createSignal({ runs: 0, clean: 0 });
  let played: { attack: number; midi: number }[] = [];
  let tries = 0;
  let silent = 0;
  /** Notes from before this do not resume a pause. */
  let deafUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let stopWaiting = () => {};

  function halt() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    stopWaiting();
    cues.silence();
  }

  function prepare() {
    halt();
    clock.tick();
    setPhase("ready");
    setResult(null);
    stopWaiting = whenStill(listening, count);
  }

  function count() {
    const steps = series();
    if (steps.length === 0) return;
    const { bpm } = level();
    const beat = 60 / bpm;
    const spacing = beat / notesPerBeat;
    const start = input.now() + LEAD;
    const first = start + COUNT_IN * beat;
    const asked = steps.map(({ pitchClass, slot }, i) => ({
      at: first + (slot ?? i) * spacing,
      pitchClass,
    }));
    const end = asked.at(-1)?.at ?? first;
    const places = grid().length;
    const before = input.report();
    played = [];
    for (let i = 0; i < COUNT_IN; i++) {
      cues.click(LEAD + i * beat, i === 0 ? "accent" : "count");
    }
    if (settings.click) {
      for (let at = first; at <= end + 0.001; at += beat) cues.click(at - start + LEAD, "soft");
    }
    setCurrent(-1);
    setPhase("count");

    const follow = () => {
      const now = input.now();
      if (now < first) setCurrent(Math.floor((now - start) / beat));
      else {
        setPhase("run");
        setCurrent(Math.min(places - 1, Math.floor((now - first) / spacing)));
      }
      if (now < end + LAST_NOTE) frame = requestAnimationFrame(follow);
      else finish();
    };
    const finish = () => {
      if (soundWasLost(before, input.report())) return prepare();
      judge(judgeTempo(asked, played, spacing), bpm);
    };
    follow();
  }

  function judge(run: TempoResult, bpm: number) {
    if (run.right === 0 && run.extra === 0) {
      silent++;
      return silent >= SILENT_RUNS ? pause() : prepare();
    }
    silent = 0;
    props.trial?.onRun(run, bpm);
    session?.run({
      bpm,
      notesPerBeat,
      notes: run.notes.length,
      right: run.right,
      extra: run.extra,
      spreadMs: run.spreadMs,
      driftMs: run.driftMs,
      offsetMs: Math.round(1000 * run.offset),
      clean: run.clean,
    });
    answers.push(run.clean);
    setTotals(({ runs, clean }) => ({ runs: runs + 1, clean: clean + (run.clean ? 1 : 0) }));
    setLevel((now) => nextTempo(now, run.clean));
    setResult(run);
    setPhase("result");
    if (settings.sounds) deafUntil = input.now() + cues.play(run.clean ? "right" : "wrong");
    tries = run.clean ? 0 : tries + 1;
    timer = setTimeout(() => {
      const { limit } = props;
      const { ms } = outcome();
      if (limit && (ms >= limit.ms || answers.length >= limit.answers)) props.onLimit?.(outcome());
      else if (!props.trial && (tries === 0 || tries >= TRIES)) skip();
      else prepare();
    }, RESULT);
  }

  function skip() {
    tries = 0;
    setIndex((now) => (now + 1) % Math.max(1, all.length));
    prepare();
  }

  function pause() {
    halt();
    setPhase("paused");
    // More plucks of the same order do not resume.
    deafUntil = input.now() + 0.5;
  }

  function change(by: number) {
    setLevel(({ bpm }) => ({
      bpm: Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, bpm + by)),
      streak: 0,
    }));
    tries = 0;
    prepare();
  }

  onCleanup(
    input.onNote((note: HeardNote) => {
      const midi = Math.round(hzToMidi(note.hz, tuned.a4Hz));
      played.push({ attack: note.attack, midi });
      if (note.attack < deafUntil) return;
      if (phase() === "paused") return prepare();
      // During a series, quick repeated notes may be the exercise.
      if (phase() === "run") return;
      const gesture = gestures?.(midi, note.attack);
      if (gesture === "pause") pause();
      if (gesture === "skip") skip();
    }),
  );
  onCleanup(halt);
  prepare();

  /** The note that is on, or the one before a rest. */
  const now = () => {
    if (phase() !== "run") return 0;
    return (
      grid()
        .slice(0, current() + 1)
        .findLast((note) => note !== null) ?? 0
    );
  };
  const title = () => {
    const step = series()[now()];
    return step ? stepTitle(step) : "";
  };
  const heading = () => {
    if (phase() === "paused") return t().paused;
    if (phase() === "count" && current() >= 0) return String(current() + 1);
    const run = result();
    if (run) return run.clean ? t().clean : t().notesRight(run.right, run.notes.length);
    return seriesHeading(series()[now()]);
  };
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    const run = result();
    if (!run) return props.trial?.say ?? seriesHint(series());
    const parts = [];
    if (run.right > 1) parts.push(t().spread(run.spreadMs));
    if (run.right > 2 && run.driftMs > DRIFT) parts.push(t().drags);
    if (run.right > 2 && run.driftMs < -DRIFT) parts.push(t().rushes);
    if (run.extra > 0) parts.push(t().extraNotes(run.extra));
    return parts.join(" · ");
  };

  return (
    <main class="stage" classList={{ right: result()?.clean, mistake: result()?.clean === false }}>
      <header>
        <div class="toggles">
          <button type="button" aria-label={t().slower} onClick={() => change(-5)}>
            −
          </button>
          <span class="bpm">{t().bpm(level().bpm)}</span>
          <button type="button" aria-label={t().faster} onClick={() => change(5)}>
            +
          </button>
          <span>{t().streak(Math.max(0, level().streak), CLEAN_RUNS)}</span>
        </div>
        <div class="toggles">
          <HelpButton exercise={exercise} onOpen={pause} />
          <button
            type="button"
            onClick={() => props.onFinish({ bpm: level().bpm, ...totals() }, outcome())}
          >
            {t().stop}
          </button>
        </div>
      </header>
      <section class="prompt" aria-live="off">
        <p class="string-name">{title()}</p>
        <h1>{heading()}</h1>
        <p class="feedback">{feedback()}</p>
        <Series
          steps={series()}
          grid={grid()}
          notesPerBeat={notesPerBeat}
          active={phase() === "run" ? current() : null}
          result={result()}
        />
        <Neck at={series()[now()]?.at ?? []} around={series()[0]?.around ?? []} />
      </section>
      <footer>
        <Level input={input} gate={listening.loudness().gate} />
      </footer>
    </main>
  );
}

export function TempoSummary(props: {
  summary: TempoSummaryData;
  onAgain: () => void;
  onBack: () => void;
}) {
  return (
    <main class="setup">
      <h1>{props.summary.runs > 0 ? t().bpm(props.summary.bpm) : t().nothing}</h1>
      <Show when={props.summary.runs > 0}>
        <p>{t().cleanRuns(props.summary.clean, props.summary.runs)}</p>
      </Show>
      <div class="actions">
        <button type="button" class="primary" onClick={() => props.onAgain()}>
          {t().again}
        </button>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
      </div>
    </main>
  );
}
