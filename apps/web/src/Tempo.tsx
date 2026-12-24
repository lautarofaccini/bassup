import { type HeardNote, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  CLEAN_RUNS,
  createGestures,
  exerciseSteps,
  FASTEST_BPM,
  gridOf,
  hzToMidi,
  isOnTime,
  judgeTempo,
  nextTempo,
  pitchClassName,
  pitchClassOf,
  SLOWEST_BPM,
  type Step,
  seriesOf,
  TEMPO_TRIES,
  type TempoResult,
  tempoAfter,
} from "@bassup/core";
import { createSignal, type JSX, onCleanup, Show } from "solid-js";
import { createCues } from "./cues.ts";
import { HandsFree } from "./HandsFree.tsx";
import { Heading } from "./Heading.tsx";
import { HelpButton } from "./Help.tsx";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { noteName, stepTitle } from "./names.ts";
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
/** Series that an evaluation repeats because the computer lost sound. */
const EXCUSED = 4;
/** Failed tries before it goes on to the next series. */
const TRIES = 3;
/** Faster or slower than this from start to end is worth telling, in ms. */
const DRIFT = 40;

/** Of each note of the example, when they do not ring on. */
const EXAMPLE_LENGTH = 0.6;

type Phase = "example" | "ready" | "count" | "run" | "result" | "paused";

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
  trial?: {
    readonly say: string;
    /** The notes of the example ring until the next one. */
    readonly rings: boolean;
    readonly onRun: (run: TempoResult, bpm: number) => void;
    readonly onPause: (on: boolean) => void;
    readonly buttons: () => JSX.Element;
  };
  /** Finds out whether it is known at this tempo. */
  assess?:
    | {
        readonly title: string;
        readonly bpm: number;
        readonly onVerdict: (passed: boolean, result: Result) => void;
      }
    | undefined;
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

  const [level, setLevel] = createSignal(
    props.assess ? { bpm: props.assess.bpm, streak: 0 } : tempoAfter(firstBpm, past.runs),
  );
  const [index, setIndex] = createSignal(past.runs.length % Math.max(1, all.length));
  const series = () => all[index()] ?? [];
  const grid = () => gridOf(series(), 4 * notesPerBeat);
  const [phase, setPhase] = createSignal<Phase>("ready");
  /** Beat of the count or place of the series that is on now. */
  const [current, setCurrent] = createSignal(0);
  const [result, setResult] = createSignal<TempoResult | null>(null);
  const [totals, setTotals] = createSignal({ runs: 0, clean: 0 });
  /** A note that is not of the series, and the one that goes there. */
  const [wrong, setWrong] = createSignal<string | null>(null);
  let isShown = !props.trial;
  let played: { attack: number; midi: number }[] = [];
  let tries = 0;
  let silent = 0;
  let excused = 0;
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
    setWrong(null);
    if (!isShown) return showExample();
    stopWaiting = whenStill(listening, count);
  }

  /** Plays the series once, to know how it goes. */
  function showExample() {
    const spacing = 60 / level().bpm / notesPerBeat;
    const steps = series();
    const slots = steps.map(({ slot }, i) => slot ?? i);
    const places = grid().length;
    setPhase("example");
    setCurrent(-1);
    cues.strum(
      steps.flatMap((step, i) => {
        const midi = pitchOf(step);
        const at = slots[i] ?? i;
        const until = props.trial?.rings ? (slots[i + 1] ?? places) - at : EXAMPLE_LENGTH;
        return midi === null ? [] : [{ at: at * spacing, length: until * spacing, midi }];
      }),
      tuned.a4Hz,
      LEAD,
    );
    for (let i = 0; i < places; i += notesPerBeat) cues.click(LEAD + i * spacing, "count");
    const start = cues.now() + LEAD;
    const follow = () => {
      const at = (cues.now() - start) / spacing;
      setCurrent(Math.min(places - 1, Math.floor(at)));
      if (at < places) {
        frame = requestAnimationFrame(follow);
        return;
      }
      isShown = true;
      prepare();
    };
    follow();
  }

  function pitchOf({ at: [place], midi }: Step): number | null {
    const open = place && tuned.strings[place.string];
    return midi ?? (open ? open.midi + place.fret : null);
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
      const run = judgeTempo(asked, played, spacing);
      if (soundWasLost(before, input.report()) && !isEnough(run)) return prepare();
      judge(run, bpm);
    };
    follow();
  }

  /** In an evaluation, a series that went well despite the lost sound is enough. */
  function isEnough(run: TempoResult): boolean {
    if (!props.assess) return false;
    return isOnTime(run) || excused++ >= EXCUSED;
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
    if (settings.sounds) deafUntil = input.now() + cues.play(isGood(run) ? "right" : "wrong");
    tries = run.clean ? 0 : tries + 1;
    timer = setTimeout(() => {
      const { limit, assess } = props;
      const { ms } = outcome();
      if (assess && (isOnTime(run) || answers.length >= TEMPO_TRIES)) {
        assess.onVerdict(isOnTime(run), outcome());
      } else if (assess) prepare();
      else if (limit && (ms >= limit.ms || answers.length >= limit.answers))
        props.onLimit?.(outcome());
      else if (!props.trial && (tries === 0 || tries >= TRIES)) skip();
      else prepare();
    }, RESULT);
  }

  function skip() {
    if (props.assess) return props.assess.onVerdict(false, outcome());
    tries = 0;
    setIndex((now) => (now + 1) % Math.max(1, all.length));
    prepare();
  }

  function pause() {
    halt();
    setWrong(null);
    setResult(null);
    setPhase("paused");
    props.trial?.onPause(true);
    // More plucks of the same order do not resume.
    deafUntil = input.now() + 0.5;
  }

  function resume() {
    props.trial?.onPause(false);
    prepare();
  }
  const toggle = () => (phase() === "paused" ? resume() : pause());
  onToggle(toggle);

  /** Tells a note that is not one of those around this moment. */
  function check(midi: number) {
    const at = now();
    const near = series().slice(Math.max(0, at - 1), at + 2);
    if (near.some(({ pitchClass }) => pitchClass === pitchClassOf(midi))) return;
    const asked = series()[at];
    if (!asked) return;
    const name = pitchClassName(asked.pitchClass, settings.notation);
    setWrong(t().playedInstead(noteName(midi), name));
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
      if (phase() === "paused") return resume();
      if (phase() === "example") return;
      // During a series, quick repeated notes may be the exercise.
      if (phase() === "run") return check(midi);
      const gesture = gestures?.(midi, note.attack);
      if (gesture === "pause") pause();
      if (gesture === "skip") skip();
    }),
  );
  onCleanup(halt);
  prepare();

  /** An evaluation asks for the tempo, not for a perfect series. */
  const isGood = (run: TempoResult | null) => run && (props.assess ? isOnTime(run) : run.clean);
  const isMoving = () => phase() === "run" || phase() === "example";
  /** The note that is on, or the one before a rest. */
  const now = () => {
    if (!isMoving()) return 0;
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
    if (phase() === "example") return t().example;
    if (phase() === "count" && current() >= 0) return String(current() + 1);
    const run = result();
    if (run) return isGood(run) ? t().clean : t().notesRight(run.right, run.notes.length);
    return seriesHeading(series()[now()]);
  };
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    const run = result();
    const mistake = wrong();
    if (!run) return mistake ?? props.trial?.say ?? seriesHint(series());
    const parts = [];
    if (mistake && run.right < run.notes.length) parts.push(mistake);
    if (run.right > 1) parts.push(t().spread(run.spreadMs));
    if (run.right > 2 && run.driftMs > DRIFT) parts.push(t().drags);
    if (run.right > 2 && run.driftMs < -DRIFT) parts.push(t().rushes);
    if (run.extra > 0) parts.push(t().extraNotes(run.extra));
    return parts.join(" · ");
  };

  return (
    <main
      class="stage"
      classList={{
        go: phase() === "run",
        resting: phase() === "paused",
        right: isGood(result()) === true,
        mistake: isGood(result()) === false || wrong() !== null,
      }}
    >
      <header>
        <div class="toggles">
          <Show when={props.assess}>{(now) => <span>{now().title}</span>}</Show>
          <Show when={!props.assess}>
            <button type="button" aria-label={t().slower} onClick={() => change(-5)}>
              −
            </button>
          </Show>
          <span class="bpm">{t().bpm(level().bpm)}</span>
          <Show when={!props.assess}>
            <button type="button" aria-label={t().faster} onClick={() => change(5)}>
              +
            </button>
          </Show>
          <Show when={!props.trial && !props.assess}>
            <span>{t().streak(Math.max(0, level().streak), CLEAN_RUNS)}</span>
          </Show>
        </div>
        <div class="toggles">
          <Show when={props.assess} fallback={<HelpButton exercise={exercise} onOpen={pause} />}>
            <button type="button" onClick={skip}>
              {t().cannot}
            </button>
          </Show>
          <button type="button" onClick={toggle}>
            {phase() === "paused" ? t().resume : t().pause}
          </button>
          {props.trial?.buttons()}
          <button
            type="button"
            onClick={() => props.onFinish({ bpm: level().bpm, ...totals() }, outcome())}
          >
            {t().stop}
          </button>
        </div>
      </header>
      <section class="prompt beside" aria-live="off">
        <div class="words">
          <p class="string-name">{title()}</p>
          <Heading text={heading()} />
          <p class="feedback">{feedback()}</p>
        </div>
        <Series
          steps={series()}
          grid={grid()}
          notesPerBeat={notesPerBeat}
          active={isMoving() ? current() : null}
          result={result()}
        />
        <Neck at={series()[now()]?.at ?? []} around={series()[0]?.around ?? []} />
      </section>
      <footer>
        <Show when={!props.trial}>
          <HandsFree skip={props.assess ? t().cannot : undefined} />
        </Show>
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
