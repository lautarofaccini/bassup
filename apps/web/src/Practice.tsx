import {
  type Answer,
  fretsFor,
  hzToMidi,
  type ItemProgress,
  judge,
  type NeckQuestion,
  neckQuestions,
  neckRoute,
  nextQuestion,
  pitchClassName,
  questionKey,
  recordAnswer,
} from "@bassup/core";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { noteName, questionName, stringName } from "./names.ts";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";

const REVEAL_AFTER = 8000;
const SKIP_AFTER = 8000;
/** With the neck in sight there is no hurry. */
const GUIDED_PAUSE_AFTER = 20_000;
/** Time to read "right" before it asks to mute the string. */
const PRAISE = 700;
/** Questions in a row without any sound before it waits for the player. */
const PAUSE_AFTER = 3;

/** One note across the neck, or any note. */
export type Exercise = "route" | "random";

interface Question extends NeckQuestion {
  /** The neck is shown and the answer does not count. */
  readonly guided: boolean;
}

type Phase = "asking" | "revealed" | "right" | "paused";

export type Progress = ReadonlyMap<string, ItemProgress>;

export function Practice(props: {
  exercise: Exercise;
  listening: Listening;
  onFinish: (progress: Progress) => void;
}) {
  const { input, loudness } = props.listening;
  const bass = instrument();
  const tuned = tuning();
  const options = neckOptions();
  const questions = neckQuestions(bass, tuned, options);
  const route = props.exercise === "route" ? neckRoute(bass, tuned, options) : [];
  const progress = new Map<string, ItemProgress>();
  let position = 0;
  function pick(previous: Question | null): Question {
    const step = route[position++ % route.length];
    return step ?? { ...nextQuestion(questions, progress, previous), guided: false };
  }
  const [question, setQuestion] = createSignal(pick(null));
  const [muting, setMuting] = createSignal(false);
  const [phase, setPhase] = createSignal<Phase>("asking");
  const [mistake, setMistake] = createSignal<{ answer: Answer; midi: number } | null>(null);
  const [score, setScore] = createSignal({ right: 0, asked: 0 });
  let shownAt = 0;
  let recorded = false;
  let heardSomething = false;
  let silent = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWaiting = () => {};

  function later(ms: number, action: () => void) {
    clearTimeout(timer);
    timer = setTimeout(action, ms);
  }

  /** Only the first answer to each question counts. */
  function record(right: boolean) {
    if (recorded) return;
    recorded = true;
    const key = questionKey(question());
    progress.set(key, recordAnswer(progress.get(key), right));
    setScore(({ right: before, asked }) => ({ right: before + (right ? 1 : 0), asked: asked + 1 }));
  }

  /** A string that rings on would answer the next question by itself. */
  function askOnceMuted(next: Question) {
    stopWaiting();
    stopWaiting = whenStill(props.listening, () => ask(next));
  }

  function ask(next: Question) {
    setQuestion(next);
    setMistake(null);
    setMuting(false);
    setPhase("asking");
    recorded = next.guided;
    heardSomething = false;
    shownAt = input.now();
    if (next.guided) later(GUIDED_PAUSE_AFTER, pause);
    else later(REVEAL_AFTER, reveal);
  }

  const askNext = () => askOnceMuted(pick(question()));

  function pause() {
    clearTimeout(timer);
    setPhase("paused");
  }

  function reveal() {
    silent = heardSomething ? 0 : silent + 1;
    if (silent >= PAUSE_AFTER) {
      // Nobody is playing: this question does not count.
      pause();
      return;
    }
    record(false);
    setPhase("revealed");
    later(SKIP_AFTER, askNext);
  }

  onCleanup(
    input.onNote((note) => {
      // The string may still be ringing from the previous answer.
      if (note.attack < shownAt || phase() === "right") return;
      heardSomething = true;
      silent = 0;
      if (phase() === "paused") return askOnceMuted(question());
      const midi = Math.round(hzToMidi(note.hz, tuned.a4Hz));
      const answer = judge(bass, tuned, question(), midi);
      record(answer === "right");
      if (answer === "right") {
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
  ask(question());

  const shown = () => phase() !== "paused" && (question().guided || phase() === "revealed");
  /** The same note on the other strings, to see the shape it makes. */
  const others = () =>
    question().guided
      ? tuned.strings.flatMap((_, string) =>
          string === question().string || settings.skippedStrings.includes(string)
            ? []
            : fretsFor(bass, tuned, { ...question(), string }, settings.zone).map((fret) => ({
                string,
                fret,
              })),
        )
      : [];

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
          <p class="string-name">{stringName(question().string)}</p>
          <h1>{pitchClassName(question().pitchClass, settings.notation)}</h1>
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
          <Neck
            string={question().string}
            frets={fretsFor(bass, tuned, question(), question().guided ? settings.zone : 12)}
            others={others()}
          />
        </Show>
      </section>
      <footer>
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
      .map(([key, item]) => {
        const [string = 0, pitchClass = 0] = key.split(":").map(Number);
        return `${questionName({ string, pitchClass })} (${item.right}/${item.asked})`;
      });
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
