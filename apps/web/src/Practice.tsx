import { type HeardNote, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  type Answer,
  createGestures,
  forgiven,
  GESTURE_WAIT,
  type Gesture,
  gestureOf,
  hzToMidi,
  type ItemProgress,
  isOutOfTune,
  isStuck,
  judgeRung,
  judgeStep,
  recordAnswer,
  type Step,
} from "@bassup/core";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { type Cue, createCues, speak } from "./cues.ts";
import { HandsFree } from "./HandsFree.tsx";
import { Heading } from "./Heading.tsx";
import { HelpButton } from "./Help.tsx";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { headingOf, noteName, spokenStep, stepName, stepTitle } from "./names.ts";
import { type Past, startSession } from "./progress.ts";
import {
  createClock,
  createQuestions,
  type Limit,
  type Progress,
  type Result,
} from "./questions.ts";
import { instrument, settings, t, tuning } from "./settings.ts";

const REVEAL_AFTER = 8000;
/** A note that was just shown for the first time. */
const REVEAL_NEW_AFTER = 14_000;
const SKIP_AFTER = 8000;
/** With the neck in sight there is no hurry. */
const GUIDED_PAUSE_AFTER = 20_000;
/** To find something from memory in an evaluation, and to go on with the series. */
const ASSESS_FIRST = 12_000;
const ASSESS_NEXT = 8000;
/** Unanswered questions that do not count because the computer lost sound. */
const ASSESS_EXCUSED = 3;
/** Unanswered in silence before the evaluation waits for the player. */
const ASSESS_SILENT = 2;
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

type Phase = "asking" | "revealed" | "missed" | "right" | "paused";

export function Practice(props: {
  exercise: Exercise;
  listening: Listening;
  past: Past;
  /** Finds out whether it is known: it never shows the answer. */
  assess?:
    | {
        readonly title: string;
        readonly onVerdict: (passed: boolean, result: Result) => void;
      }
    | undefined;
  /** Without a limit it never ends by itself. */
  limit?: Limit | undefined;
  onLimit?: (result: Result) => void;
  onFinish: (result: Result) => void;
}) {
  const { input, loudness } = props.listening;
  const bass = instrument();
  const tuned = tuning();
  const questions = createQuestions(props.exercise, props.past, props.assess ? "never" : "auto");
  const clock = createClock();
  const progress = new Map<string, ItemProgress>();
  const session = startSession(props.exercise, props.listening);
  onCleanup(() => session.end());
  const [question, setQuestion] = createSignal(questions.next());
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
  /** Whole questions of an evaluation. */
  const outcomes: boolean[] = [];
  /** Mistakes in the current one. */
  let strikes = 0;
  let excused = 0;
  /** The question before was a mistake only because of the silence. */
  let silentMiss = false;
  /** It already waited for someone to play. */
  let waited = false;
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
    const result = {
      step: questions.indexOf(asked),
      outcome: answer === "right" ? ("correct" as const) : answer,
      played: note
        ? { midi: Math.round(hzToMidi(note.hz, tuned.a4Hz)), hz: note.hz, clarity: note.clarity }
        : null,
      responseMs: note ? Math.round((note.attack - shownAt) * 1000) : null,
    };
    if (heardSomething) session.attempt(asked, result);
    else unheard.push(() => session.attempt(asked, result));
    const name = stepName(asked);
    progress.set(name, recordAnswer(progress.get(name), right));
    questions.answer(asked, right);
    setScore(({ right: before, asked }) => ({ right: before + (right ? 1 : 0), asked: asked + 1 }));
  }

  const result = (): Result => ({ progress, answers: questions.answers, ms: clock.tick() });

  function isOver(): boolean {
    const { limit } = props;
    if (!limit) return false;
    if (isStuck(questions.answers)) return true;
    const { answers, ms } = result();
    // The time may end during the help: nothing was answered yet.
    if (answers.length === 0 || !questions.atStart()) return false;
    if (limit.early && questions.isDone()) return true;
    return ms >= limit.ms || answers.length >= limit.answers;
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
    clock.tick();
    if (next.first) {
      root = null;
      strikes = 0;
    }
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
    else if (props.assess) later(next.first ? ASSESS_FIRST : ASSESS_NEXT, giveUp);
    else later(questions.isNew(next) ? REVEAL_NEW_AFTER : REVEAL_AFTER, reveal);
  }

  function askNext() {
    const { assess } = props;
    if (assess) {
      const verdict = judgeRung(outcomes, questions.size, props.exercise.kind);
      if (verdict !== null) return assess.onVerdict(verdict, result());
    } else if (isOver()) return props.onLimit?.(result());
    askOnceMuted(questions.next());
  }

  /** The question of an evaluation went wrong: on to another one. */
  function miss() {
    outcomes.push(false);
    questions.skipSeries();
    stopVoice();
    setPhase("missed");
    later(EAR_PRAISE, askNext);
  }

  function strike(asked: Step) {
    if (!props.assess || asked.guided || soundWasLost(reportThen, input.report())) return;
    strikes++;
    if (strikes > forgiven(questions.size)) miss();
  }

  function giveUp() {
    settleDoubt(true);
    if (phase() === "missed") return;
    silent = heardSomething ? 0 : silent + 1;
    if (silent >= ASSESS_SILENT && !waited) {
      // Maybe nobody is playing: neither of them counts.
      waited = true;
      silent = 0;
      if (silentMiss) outcomes.pop();
      silentMiss = false;
      return pause();
    }
    record("timeout");
    silentMiss = false;
    if (soundWasLost(reportThen, input.report()) && excused < ASSESS_EXCUSED) {
      excused++;
      questions.skipSeries();
      return askNext();
    }
    silentMiss = !heardSomething;
    miss();
  }

  function pause() {
    clearTimeout(timer);
    stopWaiting();
    stopVoice();
    unheard = [];
    setPhase("paused");
  }

  function toggle() {
    if (phase() === "paused") return askOnceMuted(question());
    pause();
    shownAt = input.now() + 0.5;
  }
  onToggle(toggle);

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
    if (props.assess) miss();
    else askNext();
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
      if (note.attack <= shownAt || phase() === "right" || phase() === "missed") return;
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
        if (phase() === "missed") return;
        stopVoice();
        record(answer, note);
        if (asked.semitones !== null) root ??= midi - asked.semitones;
        ringing = midi;
        const latest = offsets.get(asked.string) ?? [];
        latest.push(100 * (hzToMidi(note.hz, tuned.a4Hz) - midi));
        offsets.set(asked.string, latest.slice(-4));
        setOutOfTune([...offsets.values()].some(isOutOfTune));
        if (!asked.last) return ask(questions.next(), note.attack);
        outcomes.push(true);
        setMistake(null);
        setPhase("right");
        cue("right");
        later(asked.prompt === "ear" ? EAR_PRAISE : PRAISE, () => {
          askNext();
          setMuting(true);
        });
      } else {
        setMistake({ answer, midi });
        if (asked.prompt === "ear" && !props.assess) playAgain(asked);
        const confirm = () => {
          record(answer, note);
          cue("wrong");
          strike(asked);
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
  return (
    <main class="stage" classList={{ [phase()]: true, mistake: mistake() !== null }}>
      <header>
        <span>{props.assess?.title ?? t().score(score().right, score().asked)}</span>
        <div class="toggles">
          <Show
            when={props.assess}
            fallback={<HelpButton exercise={props.exercise} onOpen={pause} />}
          >
            <button type="button" disabled={phase() !== "asking"} onClick={() => obey("skip")}>
              {t().dontKnow}
            </button>
          </Show>
          <button type="button" onClick={toggle}>
            {phase() === "paused" ? t().resume : t().pause}
          </button>
          <button type="button" onClick={() => props.onFinish(result())}>
            {t().stop}
          </button>
        </div>
      </header>
      <section class="prompt" aria-live="polite">
        <p class="string-name">
          {phase() === "paused" ? "\u00a0" : stepTitle(question(), solved())}
        </p>
        <Heading
          text={
            phase() === "paused"
              ? t().paused
              : headingOf(question(), solved() || shown(), sounding())
          }
        />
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
            <Match when={phase() === "missed"}>{t().another}</Match>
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
        <Neck
          hidden={!shown()}
          at={question().at}
          around={question().guided ? question().around : []}
        />
      </section>
      <footer>
        <Show
          when={outOfTune() || loudness().noisy}
          fallback={<HandsFree skip={props.assess ? t().dontKnow : undefined} />}
        >
          <p class="error">{outOfTune() ? t().outOfTune : t().loud}</p>
        </Show>
        <Level input={input} gate={loudness().gate} />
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
