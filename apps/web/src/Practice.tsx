import { type HeardNote, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  type Answer,
  degreeName,
  exerciseSteps,
  fretsFor,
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
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { noteName, stepName, stepTitle } from "./names.ts";
import { type Past, startSession } from "./progress.ts";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";

const REVEAL_AFTER = 8000;
const SKIP_AFTER = 8000;
/** With the neck in sight there is no hurry. */
const GUIDED_PAUSE_AFTER = 20_000;
/** Time to read "right" before it asks to mute the string. */
const PRAISE = 700;
/** Questions in a row without any sound before it waits for the player. */
const PAUSE_AFTER = 3;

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

  function later(ms: number, action: () => void) {
    clearTimeout(timer);
    timer = setTimeout(action, ms);
  }

  /** Only the first answer to each question counts. */
  function record(answer: Answer | "timeout", note?: HeardNote) {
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
    if (next.first) root = null;
    setQuestion(next);
    setMistake(null);
    setMuting(false);
    setPhase("asking");
    recorded = next.guided;
    heardSomething = false;
    shownAt = since;
    reportThen = input.report();
    if (next.guided) later(GUIDED_PAUSE_AFTER, pause);
    else later(REVEAL_AFTER, reveal);
  }

  const askNext = () => askOnceMuted(pick());

  function pause() {
    clearTimeout(timer);
    unheard = [];
    setPhase("paused");
  }

  function reveal() {
    silent = heardSomething ? 0 : silent + 1;
    if (silent >= PAUSE_AFTER) {
      // Nobody is playing: this question does not count.
      pause();
      return;
    }
    record("timeout");
    setPhase("revealed");
    later(SKIP_AFTER, askNext);
  }

  onCleanup(
    input.onNote((note) => {
      // The string may still be ringing from the previous answer.
      if (note.attack <= shownAt || phase() === "right") return;
      const midi = Math.round(hzToMidi(note.hz, tuned.a4Hz));
      if (midi === ringing) return;
      heardSomething = true;
      silent = 0;
      for (const save of unheard) save();
      unheard = [];
      if (phase() === "paused") return askOnceMuted(question());
      const asked = question();
      const answer = judgeStep(bass, tuned, asked, midi, root);
      record(answer, note);
      if (answer === "right") {
        if (asked.semitones !== null) root ??= midi - asked.semitones;
        ringing = midi;
        const latest = offsets.get(asked.string) ?? [];
        latest.push(100 * (hzToMidi(note.hz, tuned.a4Hz) - midi));
        offsets.set(asked.string, latest.slice(-4));
        setOutOfTune([...offsets.values()].some(isOutOfTune));
        if (!asked.last) return ask(pick(), note.attack);
        setMistake(null);
        setPhase("right");
        later(PRAISE, () => {
          setMuting(true);
          askNext();
        });
      } else setMistake({ answer, midi });
    }),
  );
  onCleanup(() => {
    clearTimeout(timer);
    stopWaiting();
  });
  ask(question(), input.now());

  const shown = () => phase() !== "paused" && (question().guided || phase() === "revealed");
  const heading = () => {
    const { prompt, pitchClass, semitones } = question();
    if (shown() || prompt === "note") return pitchClassName(pitchClass, settings.notation);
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
          <p class="string-name">{stepTitle(question())}</p>
          <h1>{heading()}</h1>
        </Show>
        <p class="feedback">
          <Switch fallback={question().guided ? t().guided : t().fromMemory}>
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
