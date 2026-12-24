import type { Exercise } from "@bassup/content";
import {
  exerciseSteps,
  FASTEST_BPM,
  gridOf,
  SLOWEST_BPM,
  type Step,
  seriesOf,
  tempoAfter,
} from "@bassup/core";
import { createSignal, type JSX, onCleanup, Show } from "solid-js";
import { createCues, speak } from "./cues.ts";
import { Heading } from "./Heading.tsx";
import { HelpButton } from "./Help.tsx";
import { onToggle } from "./keys.ts";
import { Neck } from "./Neck.tsx";
import { headingOf, spokenStep, stepTitle } from "./names.ts";
import { type Past, saveFollowed } from "./progress.ts";
import { createClock, createQuestions, type Limit, type Result } from "./questions.ts";
import { Series, seriesHeading, seriesHint } from "./Series.tsx";
import { instrument, neckOptions, PACES, setSettings, settings, t, tuning } from "./settings.ts";

interface FollowProps {
  exercise: Exercise;
  past: Past;
  limit?: Limit | undefined;
  onLimit?: (result: Result) => void;
  onFinish: (result: Result) => void;
}

/** Practice without a microphone: the app leads and does not check. */
export function Follow(props: FollowProps) {
  return props.exercise.tempo ? <FollowTempo {...props} /> : <FollowQuestions {...props} />;
}

/** Saves now and then, so closing the app loses little. */
const SAVE_EVERY = 5;

function createLog({ exercise }: FollowProps) {
  const clock = createClock();
  let questions = 0;
  let saved = 0;
  function save() {
    void saveFollowed(exercise, questions, clock.tick() - saved);
    saved = clock.tick();
    questions = 0;
  }
  onCleanup(save);
  return {
    count() {
      questions++;
      if (questions >= SAVE_EVERY) save();
    },
    /** Starts counting again after a pause. */
    skipTime() {
      const before = clock.tick();
      return () => {
        saved += clock.tick() - before;
      };
    },
    result: (): Result => ({ progress: new Map(), answers: [], ms: clock.tick() }),
    isOver: (limit: Limit | undefined) => limit !== undefined && clock.tick() >= limit.ms,
  };
}

function Stage(props: {
  exercise: Exercise;
  controls: JSX.Element;
  paused: boolean;
  onPause: () => void;
  onFinish: () => void;
  /** Next to the words, when the screen is wide. */
  series?: JSX.Element;
  neck: JSX.Element;
  children: JSX.Element;
}) {
  onToggle(() => props.onPause());
  return (
    <main class="stage" classList={{ resting: props.paused }}>
      <header>
        <div class="toggles">{props.controls}</div>
        <div class="toggles">
          <HelpButton
            exercise={props.exercise}
            onOpen={() => {
              if (!props.paused) props.onPause();
            }}
          />
          <button type="button" onClick={() => props.onPause()}>
            {props.paused ? t().resume : t().pause}
          </button>
          <button type="button" onClick={() => props.onFinish()}>
            {t().stop}
          </button>
        </div>
      </header>
      <section class="prompt" classList={{ beside: !!props.series }} aria-live="polite">
        <div class="words">{props.children}</div>
        {props.series}
        {props.neck}
      </section>
      <footer>
        <small>{t().notListening}</small>
      </footer>
    </main>
  );
}

/** Time to compare with the answer. */
const REVEAL = 2500;

function FollowQuestions(props: FollowProps) {
  const tuned = tuning();
  const questions = createQuestions(props.exercise, props.past, "auto");
  const log = createLog(props);
  const cues = createCues();
  onCleanup(cues.close);
  const [step, setStep] = createSignal(questions.next());
  const [shown, setShown] = createSignal(false);
  const [sounding, setSounding] = createSignal(false);
  const [paused, setPaused] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopSound = () => {};
  let resumeTime = () => {};

  const later = (ms: number, action: () => void) => {
    timer = setTimeout(action, ms);
  };
  function halt() {
    clearTimeout(timer);
    stopSound();
    setSounding(false);
  }
  onCleanup(halt);

  /** Where the example is, as a pitch. */
  function pitch({ at: [place], midi }: Step): number | null {
    if (midi !== null) return midi;
    const open = place && tuned.strings[place.string];
    return open ? open.midi + place.fret : null;
  }

  function ask(next: Step) {
    halt();
    setStep(next);
    setShown(next.guided);
    const wait = () => later(1000 * settings.pace, next.guided ? advance : reveal);
    const target = pitch(next);
    if (next.prompt === "ear" && target !== null) {
      setSounding(true);
      stopSound = cues.listen([target - (next.semitones ?? 0), target], tuned.a4Hz, () => {
        setSounding(false);
        wait();
      });
    } else if (settings.voice && next.first) {
      stopSound = speak(spokenStep(next), settings.language, wait);
    } else wait();
  }

  function reveal() {
    setShown(true);
    const target = pitch(step());
    if (settings.sounds && target !== null) {
      stopSound = cues.listen([target], tuned.a4Hz, () => {});
    }
    later(REVEAL, advance);
  }

  function advance() {
    log.count();
    if (!step().guided) questions.follow(step());
    if (questions.atStart() && log.isOver(props.limit)) return props.onLimit?.(log.result());
    ask(questions.next());
  }

  function toggle() {
    if (paused()) {
      resumeTime();
      ask(step());
    } else {
      halt();
      resumeTime = log.skipTime();
    }
    setPaused(!paused());
  }

  function changePace(by: number) {
    const next = PACES[PACES.indexOf(settings.pace) + by];
    if (next) setSettings("pace", next);
  }

  ask(step());
  return (
    <Stage
      exercise={props.exercise}
      paused={paused()}
      onPause={toggle}
      onFinish={() => props.onFinish(log.result())}
      controls={
        <>
          <button type="button" aria-label={t().lessTime} onClick={() => changePace(-1)}>
            −
          </button>
          <span class="bpm">{t().pace(settings.pace)}</span>
          <button type="button" aria-label={t().moreTime} onClick={() => changePace(1)}>
            +
          </button>
        </>
      }
      neck={<Neck hidden={!shown()} at={step().at} around={step().guided ? step().around : []} />}
    >
      <p class="string-name">{stepTitle(step(), shown())}</p>
      <Heading text={headingOf(step(), shown(), sounding())} />
      <p class="feedback">
        {step().guided ? t().guided : shown() ? t().compare : sounding() ? "\u00a0" : t().findIt}
      </p>
    </Stage>
  );
}

const COUNT_IN = 4;
const LEAD = 0.4;
/** Times each series is played before the next. */
const LAPS = 2;

function FollowTempo(props: FollowProps) {
  const { exercise, past } = props;
  const { bpm: firstBpm, notesPerBeat } = exercise.tempo ?? { bpm: 60, notesPerBeat: 1 };
  const all = seriesOf(exerciseSteps(exercise, instrument(), tuning(), neckOptions(exercise)));
  const log = createLog(props);
  const cues = createCues();
  onCleanup(cues.close);
  const [bpm, setBpm] = createSignal(tempoAfter(firstBpm, past.runs).bpm);
  const [lap, setLap] = createSignal(past.runs.length * LAPS);
  /** Place of the series that is on now. Negative during the count. */
  const [current, setCurrent] = createSignal(-1);
  const [paused, setPaused] = createSignal(false);
  const series = () => all[Math.floor(lap() / LAPS) % Math.max(1, all.length)] ?? [];
  const grid = () => gridOf(series(), 4 * notesPerBeat);
  let frame = 0;
  let resumeTime = () => {};

  function halt() {
    cancelAnimationFrame(frame);
    cues.silence();
  }
  onCleanup(halt);

  function play() {
    halt();
    const beat = 60 / bpm();
    const beats = Math.ceil(grid().length / notesPerBeat);
    const start = cues.now() + LEAD;
    for (let i = 0; i < COUNT_IN + beats; i++) {
      cues.click(LEAD + i * beat, i === 0 || i === COUNT_IN ? "accent" : "count");
    }
    const follow = () => {
      const at = (cues.now() - start) / beat - COUNT_IN;
      setCurrent(at < 0 ? Math.max(-COUNT_IN, Math.floor(at)) : Math.floor(at * notesPerBeat));
      if (at < beats) {
        frame = requestAnimationFrame(follow);
        return;
      }
      log.count();
      if (log.isOver(props.limit)) return props.onLimit?.(log.result());
      setLap((now) => now + 1);
      play();
    };
    follow();
  }

  function change(by: number) {
    setBpm((now) => Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, now + by)));
    if (!paused()) play();
  }

  function toggle() {
    if (paused()) {
      resumeTime();
      play();
    } else {
      halt();
      resumeTime = log.skipTime();
    }
    setPaused(!paused());
  }

  const now = () =>
    series()[
      grid()
        .slice(0, Math.max(0, current()) + 1)
        .findLast((note) => note !== null) ?? 0
    ];
  play();
  return (
    <Stage
      exercise={props.exercise}
      paused={paused()}
      onPause={toggle}
      onFinish={() => props.onFinish(log.result())}
      controls={
        <>
          <button type="button" aria-label={t().slower} onClick={() => change(-5)}>
            −
          </button>
          <span class="bpm">{t().bpm(bpm())}</span>
          <button type="button" aria-label={t().faster} onClick={() => change(5)}>
            +
          </button>
        </>
      }
      series={
        <Series
          steps={series()}
          grid={grid()}
          notesPerBeat={notesPerBeat}
          active={current()}
          result={null}
        />
      }
      neck={<Neck at={now()?.at ?? []} around={series()[0]?.around ?? []} />}
    >
      <Show when={now()}>{(step) => <p class="string-name">{stepTitle(step())}</p>}</Show>
      <Heading text={current() < 0 ? COUNT_IN + 1 + current() : seriesHeading(now())} />
      <p class="feedback">{seriesHint(series())}</p>
    </Stage>
  );
}
