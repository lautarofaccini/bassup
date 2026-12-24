import type { Exercise, Lesson } from "@bassup/content";
import {
  type Block,
  blockLength,
  chooseNext,
  PASS_WINDOW,
  SHORTEST_BLOCK,
  type UnitState,
} from "@bassup/core";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { speak } from "./cues.ts";
import { Follow } from "./Follow.tsx";
import { markSeen, newLesson, readingTime } from "./Help.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Practice } from "./Practice.tsx";
import { exerciseOf, goalsOf, openedUnits, passedIds, readPath, type Unit, week } from "./plan.ts";
import { history, loadPast, type Past, refresh, training } from "./progress.ts";
import type { Limit, Result } from "./questions.ts";
import { settings, t } from "./settings.ts";
import { Tempo } from "./Tempo.tsx";

/** Time to read what comes next, and to get ready. */
const INTRO = 3000;
/** Below this, something easier comes next. */
const HARD = 0.5;

/** The practice of the day, or the test of a unit. */
export type SessionPlan =
  | { readonly kind: "daily"; readonly minutes: number | null }
  | { readonly kind: "test"; readonly unit: Unit };

export interface SessionSummaryData {
  readonly plan: SessionPlan;
  readonly ms: number;
  readonly blocks: readonly { readonly exercise: Exercise; readonly answers: readonly boolean[] }[];
  /** As the path was at the start. */
  readonly states: readonly UnitState[];
}

/** What a test asks for: a metronome is not needed to go on. */
export const testOf = (unit: Unit): Exercise[] => {
  const { playable } = readPath(new Set());
  return unit.exercises
    .filter((id) => playable.has(id))
    .flatMap((id) => exerciseOf(id) ?? [])
    .filter(({ tempo }) => !tempo);
};

/** One exercise after another, without touching the screen in between. */
export function Session(props: {
  plan: SessionPlan;
  listening: Listening | null;
  onFinish: (summary: SessionSummaryData) => void;
}) {
  const { plan, listening } = props;
  type Stage =
    | { at: "intro"; exercise: Exercise | null; lesson?: Lesson | undefined }
    | { at: "playing"; exercise: Exercise; past: Past; limit: Limit };
  const [stage, setStage] = createSignal<Stage>({ at: "intro", exercise: null });
  const { states } = readPath(passedIds(training()));
  const blocks: { exercise: Exercise; answers: readonly boolean[] }[] = [];
  const done: Block[] = [];
  const test = plan.kind === "test" ? testOf(plan.unit) : [];
  let ms = 0;
  let closed = false;
  let cancelIntro = () => {};
  let goOn = () => {};
  onCleanup(() => {
    closed = true;
    cancelIntro();
  });

  function keep(exercise: Exercise, result: Result) {
    ms += result.ms;
    const { answers } = result;
    if (listening && answers.length === 0) return;
    blocks.push({ exercise, answers });
    done.push({
      id: exercise.id,
      module: exercise.module,
      passed: passedIds(training()).has(exercise.id),
      hard: answers.length > 0 && answers.filter(Boolean).length / answers.length < HARD,
    });
  }

  const finish = () => props.onFinish({ plan, ms, blocks, states });

  function choose(): Exercise | undefined {
    if (plan.kind === "test") return test[blocks.length];
    const { candidates } = readPath(passedIds(training()));
    const options = candidates(history());
    const goals = goalsOf(training()).filter(
      (goal) => !goal.done && !done.some(({ id }) => id === goal.exercise.id),
    );
    const needsRest = done.at(-1)?.hard && options.some(({ passed }) => passed);
    if (goals[0] && !needsRest) return goals[0].exercise;
    return exerciseOf(chooseNext(options, done, Date.now())?.id ?? "");
  }

  async function next() {
    setStage({ at: "intro", exercise: null });
    await refresh().catch(console.warn);
    if (closed) return;
    const limit =
      plan.kind === "test"
        ? { ms: Number.POSITIVE_INFINITY, answers: PASS_WINDOW, early: false }
        : {
            ms: blockLength(plan.minutes, ms),
            answers: Number.POSITIVE_INFINITY,
            early: true,
          };
    const exercise = limit.ms < SHORTEST_BLOCK ? undefined : choose();
    if (!exercise) return finish();
    // In a test it would give the answers away.
    const lesson = plan.kind === "daily" ? newLesson(exercise) : undefined;
    setStage({ at: "intro", exercise, lesson });
    const [past] = await Promise.all([loadPast(exercise), intro(exercise, lesson)]);
    if (lesson && !closed) markSeen(lesson);
    if (!closed) setStage({ at: "playing", exercise, past, limit });
  }

  async function intro(exercise: Exercise, lesson: Lesson | undefined) {
    const cancels: (() => void)[] = [];
    cancelIntro = () => {
      for (const cancel of cancels) cancel();
    };
    const start = performance.now();
    if (settings.voice) {
      await new Promise<void>((resolve) => {
        cancels.push(speak(exercise.name[settings.language], settings.language, resolve));
      });
    }
    await new Promise<void>((resolve) => {
      const time = INTRO + (lesson ? readingTime(lesson) : 0);
      const timer = setTimeout(resolve, time - (performance.now() - start));
      cancels.push(() => clearTimeout(timer));
      goOn = resolve;
      if (!lesson || !listening) return;
      // Any note tells that it was read.
      cancels.push(
        listening.input.onNote(() => {
          if (performance.now() - start > INTRO) resolve();
        }),
      );
    });
    // The last note of the exercise before must not answer this one.
    if (listening && !closed) {
      await new Promise<void>((resolve) => cancels.push(whenStill(listening, resolve)));
    }
  }

  const playing = () => {
    const now = stage();
    return now.at === "playing" ? now : undefined;
  };
  const coming = () => {
    const now = stage();
    return now.at === "intro" ? now.exercise : null;
  };
  const lesson = () => {
    const now = stage();
    return now.at === "intro" ? now.lesson : undefined;
  };
  void next();

  return (
    <Switch
      fallback={
        <main class="stage">
          <header>
            <span>{coming() ? t().modules[coming()?.module ?? "fretboard"] : "\u00a0"}</span>
            <button type="button" onClick={finish}>
              {t().stop}
            </button>
          </header>
          <section class="prompt" aria-live="polite">
            <p class="string-name">{done.length === 0 ? t().startWith : t().nextExercise}</p>
            <h1 class="small">{coming()?.name[settings.language] ?? "\u00a0"}</h1>
            <Show when={lesson()}>
              {(each) => (
                <>
                  <p class="lesson">{each().text[settings.language]}</p>
                  <button type="button" onClick={() => goOn()}>
                    {listening ? t().playToStart : t().start}
                  </button>
                </>
              )}
            </Show>
          </section>
        </main>
      }
    >
      <Match when={playing()} keyed>
        {({ exercise, past, limit }) => {
          const onLimit = (result: Result) => {
            keep(exercise, result);
            void next();
          };
          const onFinish = (result: Result) => {
            keep(exercise, result);
            finish();
          };
          if (!listening) {
            return <Follow {...{ exercise, past, limit, onLimit, onFinish }} />;
          }
          if (exercise.tempo) {
            return (
              <Tempo
                {...{ exercise, past, limit, onLimit, listening }}
                onFinish={(_, result) => onFinish(result)}
              />
            );
          }
          return (
            <Practice
              {...{ exercise, past, limit, onLimit, onFinish, listening }}
              help={plan.kind === "test" ? "never" : "auto"}
            />
          );
        }}
      </Match>
    </Switch>
  );
}

export function SessionSummary(props: {
  summary: SessionSummaryData;
  onAgain: () => void;
  onBack: () => void;
}) {
  const { plan, ms, blocks, states } = props.summary;
  /** The same exercise may have come up several times. */
  const exercises = () => [...new Set(blocks.map(({ exercise }) => exercise))];
  const score = (exercise: Exercise) => {
    const answers = blocks.filter((each) => each.exercise === exercise).flatMap((b) => b.answers);
    return answers.length > 0 ? `${answers.filter(Boolean).length}/${answers.length}` : "";
  };
  const opened = () => openedUnits(states, readPath(passedIds(training())).states);
  const goals = () => goalsOf(training());
  const isApproved = () =>
    plan.kind === "test" && testOf(plan.unit).every(({ id }) => passedIds(training()).has(id));
  const title = () => {
    if (blocks.length === 0) return t().nothing;
    if (plan.kind === "test") return isApproved() ? t().testPassed : t().testFailed;
    return t().minutes(Math.max(1, Math.round(ms / 60_000)));
  };
  return (
    <main class="setup">
      <h1>{title()}</h1>
      <For each={opened()}>
        {(unit) => <p class="news">{t().opened(unit.name[settings.language])}</p>}
      </For>
      <Show when={exercises().length > 0}>
        <ul class="list">
          <For each={exercises()}>
            {(exercise) => (
              <li>
                {exercise.name[settings.language]} <small>{score(exercise)}</small>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={plan.kind === "daily" && blocks.length > 0}>
        <p>
          {t().goalsDone(goals().filter(({ done }) => done).length, goals().length)}
          {" · "}
          {t().streakDays(week(training()).streak)}
        </p>
      </Show>
      <div class="actions">
        <button type="button" class="primary" onClick={() => props.onBack()}>
          {t().ready}
        </button>
        <button type="button" onClick={() => props.onAgain()}>
          {plan.kind === "test" ? t().again : t().keepGoing}
        </button>
      </div>
    </main>
  );
}
