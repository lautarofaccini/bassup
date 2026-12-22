import { type HeardNote, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  type Answer,
  createGestures,
  degreeName,
  exerciseSteps,
  fretsFor,
  GESTURE_WAIT,
  type Gesture,
  gestureOf,
  hzToMidi,
  type ItemProgress,
  isOutOfTune,
  itemKey,
  judgeStep,
  neckQuestions,
  nextQuestion,
  pitchClassName,
  questionKey,
  recordAnswer,
  resumeAt,
  type Step,
  startingProgress,
} from "@bassup/core";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { type Cue, createCues, speak } from "./cues.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { noteName, spokenStep, stepName, stepTitle } from "./names.ts";
import { type Past, startSession } from "./progress.ts";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";

const REVEAL_AFTER = 8000;
const SKIP_AFTER = 8000;
/** With the neck in sight there is no hurry. */
const GUIDED_PAUSE_AFTER = 20_000;
/** Time to read "right" before it asks to mute the string. */
const PRAISE = 700;
/** The same, and to read which interval it was. */
const EAR_PRAISE = 1800;
/** Questions in a row without any sound before it waits for the player. */
const PAUSE_AFTER = 3;

/** Before an ear exercise plays its notes again, in milliseconds. */
const REPLAY = 1200;
/** Until the room is quiet after the voice, in seconds. */
const AFTER_VOICE = 0.3;

/** What random notes share. */
const RANDOM = {
  midi: null,
  semitones: null,
  pattern: null,
  root: null,
  guided: false,
  prompt: "note",
  around: [],
  first: true,
  last: true,
} as const;

type Phase = "asking" | "revealed" | "right" | "paused";

/** By name, as the summary shows it. */
export type Progress = ReadonlyMap<string, ItemProgress>;

export function Practice(props: {
  exercise: Exercise;
  listening: Listening;
  past: Past;
  onFinish: (progress: Progress) => void;
}) {
  const { input, loudness } = props.listening;
  const bass = instrument();
  const tuned = tuning();
  const options = neckOptions();
  const questions = neckQuestions(bass, tuned, options);
  const steps = exerciseSteps(props.exercise, bass, tuned, options);
  const progress = new Map<string, ItemProgress>();
  const session = startSession(props.exercise, props.listening);
  onCleanup(() => session.end());
  /** Decides what to ask when the order is random. */
  const weights = new Map(
    questions.map((each) => {
      const key = itemKey(props.exercise, tuned, { ...RANDOM, ...each });
      return [questionKey(each), startingProgress(props.past.skills.get(key), Date.now())];
    }),
  );
  const keyOf = ({ string, pitchClass }: Step) => questionKey({ string: string ?? 0, pitchClass });
  let position = resumeAt(steps, props.past.lastStep);
  let previous: ReturnType<typeof nextQuestion> | null = null;
  function pick(): Step {
    const step = steps[position++ % steps.length];
    if (step) return step;
    previous = nextQuestion(questions, weights, previous);
    const { string } = previous;
    const at = fretsFor(bass, tuned, previous, 12).map((fret) => ({ string, fret }));
    return { ...RANDOM, ...previous, at };
  }
  const [question, setQuestion] = createSignal(pick());
  const [muting, setMuting] = createSignal(false);
  const [phase, setPhase] = createSignal<Phase>("asking");
  const [mistake, setMistake] = createSignal<{ answer: Answer; midi: number } | null>(null);
  const [score, setScore] = createSignal({ right: 0, asked: 0 });
  let shownAt = 0;
  let reportThen = input.report();
  /** How far from their pitch the right notes were, in cents, by string. */
  const offsets = new Map<number | null, number[]>();
  const [outOfTune, setOutOfTune] = createSignal(false);
  /** Pitch chosen by the player as root of the pattern. */
  let root: number | null = null;
  /** The latest right note: it may trigger again while it rings. */
  let ringing: number | null = null;
  let recorded = false;
  let heardSomething = false;
  let silent = 0;
  /** Unanswered in silence: they only count if the player was there. */
  let unheard: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWaiting = () => {};
  let stopVoice = () => {};
  const cues = createCues();
  onCleanup(cues.close);
  /** An ear exercise is playing its notes. */
  const [sounding, setSounding] = createSignal(false);
  /** While the app sounds, the microphone hears it. */
  let deaf = { from: 0, to: 0 };
  const gestures = settings.bassControl ? createGestures(tuned) : null;
  /** A mistake that may be the start of a gesture. */
  let doubt: { confirm: () => void; timer: ReturnType<typeof setTimeout> } | null = null;

  function cue(name: Cue) {
    if (!settings.sounds) return;
    const now = input.now();
    deaf = { from: now, to: now + cues.play(name) };
  }

  function settleDoubt(isMistake: boolean) {
    if (!doubt) return;
    clearTimeout(doubt.timer);
    const { confirm } = doubt;
    doubt = null;
    if (isMistake) confirm();
  }

  function later(ms: number, action: () => void) {
    clearTimeout(timer);
    timer = setTimeout(action, ms);
  }

  /** Only the first answer to each question counts. */
  function record(answer: Answer | "timeout" | "skipped", note?: HeardNote) {
    if (recorded) return;
    recorded = true;
    // The mistake may be of the computer.
    if (soundWasLost(reportThen, input.report())) return;
    const right = answer === "right";
    const asked = question();
    const step = steps.indexOf(asked);
    const result = {
      step: step < 0 ? null : step,
      outcome: answer === "right" ? ("correct" as const) : answer,
      played: note
        ? { midi: Math.round(hzToMidi(note.hz, tuned.a4Hz)), hz: note.hz, clarity: note.clarity }
        : null,
      responseMs: note ? Math.round((note.attack - shownAt) * 1000) : null,
    };
    if (heardSomething) session.attempt(asked, result);
    else unheard.push(() => session.attempt(asked, result));
    const update = (all: Map<string, ItemProgress>, key: string) =>
      all.set(key, recordAnswer(all.get(key), right));
    update(progress, stepName(question()));
    update(weights, keyOf(question()));
    setScore(({ right: before, asked }) => ({ right: before + (right ? 1 : 0), asked: asked + 1 }));
  }

  /** A string that rings on would answer the next question by itself. */
  function askOnceMuted(next: Step) {
    stopWaiting();
    stopWaiting = whenStill(props.listening, () => {
      ringing = null;
      ask(next, input.now());
    });
  }

  function ask(next: Step, since: number) {
    clearTimeout(timer);
    if (next.first) root = null;
    setQuestion(next);
    setMistake(null);
    setMuting(false);
    setPhase("asking");
    recorded = next.guided;
    heardSomething = false;
    stopVoice();
    if (next.prompt === "ear") return playNotes(next, () => begin(next, input.now() + AFTER_VOICE));
    if (!settings.voice || !next.first) return begin(next, since);
    shownAt = Number.POSITIVE_INFINITY;
    stopVoice = speak(spokenStep(next), settings.language, () =>
      begin(next, input.now() + AFTER_VOICE),
    );
  }

  function playNotes(next: Step, done: () => void) {
    const [at] = next.at;
    const target = at ? (tuned.strings[at.string]?.midi ?? 0) + at.fret : 0;
    const from = root ?? target - (next.semitones ?? 0);
    shownAt = Number.POSITIVE_INFINITY;
    setSounding(true);
    const cancel = cues.listen([from, from + (next.semitones ?? 0)], tuned.a4Hz, () => {
      setSounding(false);
      done();
    });
    stopVoice = () => {
      setSounding(false);
      cancel();
    };
  }

  function playAgain(next: Step) {
    const again = setTimeout(() => {
      playNotes(next, () => {
        shownAt = input.now() + AFTER_VOICE;
      });
    }, REPLAY);
    stopVoice();
    stopVoice = () => clearTimeout(again);
  }

  /** From now on the player can answer. */
  function begin(next: Step, since: number) {
    shownAt = since;
    reportThen = input.report();
    if (next.guided) later(GUIDED_PAUSE_AFTER, pause);
    else later(REVEAL_AFTER, reveal);
  }

  const askNext = () => askOnceMuted(pick());

  function pause() {
    clearTimeout(timer);
    stopVoice();
    unheard = [];
    setPhase("paused");
  }

  function obey(gesture: Gesture) {
    if (gesture === "pause") {
      pause();
      cue("pause");
      // More plucks of the same order do not resume.
      shownAt = input.now() + 0.5;
      return;
    }
    heardSomething = true;
    record("skipped");
    cue("pause");
    askNext();
  }

  function reveal() {
    silent = heardSomething ? 0 : silent + 1;
    if (silent >= PAUSE_AFTER) {
      // Nobody is playing: this question does not count.
      pause();
      return;
    }
    settleDoubt(true);
    record("timeout");
    setPhase("revealed");
    later(SKIP_AFTER, askNext);
  }

  onCleanup(
    input.onNote((note) => {
      // The string may still be ringing from the previous answer.
      if (note.attack <= shownAt || phase() === "right") return;
      if (note.attack >= deaf.from && note.attack <= deaf.to) return;
      const midi = Math.round(hzToMidi(note.hz, tuned.a4Hz));
      const gesture = phase() === "paused" ? null : gestures?.(midi, note.attack);
      if (gesture) {
        settleDoubt(false);
        return obey(gesture);
      }
      if (midi === ringing) return;
      if (doubt && gestureOf(tuned, midi) === null) settleDoubt(true);
      heardSomething = true;
      silent = 0;
      for (const save of unheard) save();
      unheard = [];
      if (phase() === "paused") return askOnceMuted(question());
      const asked = question();
      const answer = judgeStep(bass, tuned, asked, midi, root);
      if (answer === "right") {
        settleDoubt(true);
        stopVoice();
        record(answer, note);
        if (asked.semitones !== null) root ??= midi - asked.semitones;
        ringing = midi;
        const latest = offsets.get(asked.string) ?? [];
        latest.push(100 * (hzToMidi(note.hz, tuned.a4Hz) - midi));
        offsets.set(asked.string, latest.slice(-4));
        setOutOfTune([...offsets.values()].some(isOutOfTune));
        if (!asked.last) return ask(pick(), note.attack);
        setMistake(null);
        setPhase("right");
        cue("right");
        later(asked.prompt === "ear" ? EAR_PRAISE : PRAISE, () => {
          setMuting(true);
          askNext();
        });
      } else {
        setMistake({ answer, midi });
        if (asked.prompt === "ear") playAgain(asked);
        const confirm = () => {
          record(answer, note);
          cue("wrong");
        };
        if (!gestures || gestureOf(tuned, midi) === null) confirm();
        else doubt ??= { confirm, timer: setTimeout(() => settleDoubt(true), 1000 * GESTURE_WAIT) };
      }
    }),
  );
  onCleanup(() => {
    settleDoubt(true);
    clearTimeout(timer);
    stopVoice();
    stopWaiting();
  });
  ask(question(), input.now());

  const shown = () => phase() !== "paused" && (question().guided || phase() === "revealed");
  const solved = () => phase() === "right" || phase() === "revealed";
  const heading = () => {
    const { prompt, pitchClass, semitones } = question();
    if (prompt === "ear" && !solved()) return sounding() ? t().listen : t().repeatIt;
    if (solved() || shown() || prompt === "note")
      return pitchClassName(pitchClass, settings.notation);
    return prompt === "degree" ? degreeName(semitones ?? 0) : t().next;
  };

  return (
    <main class="stage" classList={{ [phase()]: true, mistake: mistake() !== null }}>
      <header>
        <span>{t().score(score().right, score().asked)}</span>
        <button type="button" onClick={() => props.onFinish(progress)}>
          {t().stop}
        </button>
      </header>
      <section class="prompt" aria-live="polite">
        <Show when={phase() !== "paused"} fallback={<h1>{t().paused}</h1>}>
          <p class="string-name">{stepTitle(question(), solved())}</p>
          <h1>{heading()}</h1>
        </Show>
        <p class="feedback">
          <Switch
            fallback={
              question().guided
                ? t().guided
                : question().prompt === "ear"
                  ? "\u00a0"
                  : t().fromMemory
            }
          >
            <Match when={phase() === "paused"}>{t().pausedHint}</Match>
            <Match when={phase() === "right"}>
              {t().answers.right} {muting() && t().mute}
            </Match>
            <Match when={mistake()}>
              {(wrong) => (
                <>
                  {t().answers[wrong().answer]}. {t().played(noteName(wrong().midi))}.
                </>
              )}
            </Match>
            <Match when={phase() === "revealed"}>{t().reveal}</Match>
          </Switch>
        </p>
        <Show when={shown()}>
          <Neck at={question().at} around={question().guided ? question().around : []} />
        </Show>
      </section>
      <footer>
        <Show when={outOfTune()}>
          <p class="error">{t().outOfTune}</p>
        </Show>
        <Show when={loudness.noisy}>
          <p class="error">{t().loud}</p>
        </Show>
        <Level input={input} gate={loudness.gate} />
      </footer>
    </main>
  );
}

export function Summary(props: { progress: Progress; onAgain: () => void; onBack: () => void }) {
  const items = () => [...props.progress.entries()];
  const sum = (field: "asked" | "right") =>
    items().reduce((total, [, item]) => total + item[field], 0);
  const hardest = () =>
    items()
      .filter(([, item]) => item.right < item.asked)
      .sort(([, a], [, b]) => b.weight - a.weight)
      .slice(0, 6)
      .map(([name, item]) => `${name} (${item.right}/${item.asked})`);
  return (
    <main class="setup">
      <h1>{sum("asked") > 0 ? t().score(sum("right"), sum("asked")) : t().nothing}</h1>
      <Show when={sum("asked") > 0}>
        <Show when={hardest().length > 0} fallback={<p>{t().noMistakes}</p>}>
          <h2>{t().hardest}</h2>
          <ul>
            <For each={hardest()}>{(text) => <li>{text}</li>}</For>
          </ul>
        </Show>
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
