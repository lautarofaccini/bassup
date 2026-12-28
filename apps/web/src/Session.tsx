import type { DisciplineInfo, Exercise } from "@bassup/content";
import {
  type Block,
  blockLength,
  chooseNext,
  createLadder,
  isStepDone,
  nextChosen,
  SHORTEST_BLOCK,
  startingRung,
  stepKey,
} from "@bassup/core";
import { createSignal, For, Match, onCleanup, Show, Switch } from "solid-js";
import { speak } from "./cues.ts";
import { Follow } from "./Follow.tsx";
import { HandsFree } from "./HandsFree.tsx";
import { type Lesson, markSeen, newLesson, readingTime } from "./Help.tsx";
import { IconButton } from "./icons.tsx";
import { LessonPicture } from "./LessonPicture.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { moduleName } from "./names.ts";
import { LevelBar } from "./Path.tsx";
import { Practice } from "./Practice.tsx";
import {
  candidatesOf,
  disciplines,
  exerciseOf,
  goalsOf,
  passedIds,
  pendingDisciplines,
  readLevels,
  week,
} from "./plan.ts";
import { BUILD, platform } from "./platform.ts";
import { history, loadPast, type Past, refresh, saveLevel, training } from "./progress.ts";
import type { Limit, Result } from "./questions.ts";
import { settings, t } from "./settings.ts";
import { listenPlay } from "./strumming.ts";
import { Tempo } from "./Tempo.tsx";

/** Time to read what comes next, and to get ready. */
const INTRO = 3000;
/** The last note of the exercise before has this long to end, in seconds. */
const LAST_NOTE = 2;
/** Below this, something easier comes next. */
const HARD = 0.5;

/** The practice of the day, or the search of the level. */
export type SessionPlan =
  | {
      readonly kind: "daily";
      readonly minutes: number | null;
      /** Exercises that were chosen, in order. Without any, the app chooses. */
      readonly list: readonly string[];
    }
  /** Without a discipline, all those that were never evaluated. */
  | { readonly kind: "assess"; readonly discipline: DisciplineInfo | null };

/** An exercise of an evaluation, as the report tells it. */
interface Rung {
  readonly exercise: string;
  readonly bpm: number | null;
  readonly passed: boolean;
  /** 1 for right and 0 for wrong. */
  readonly answers: string;
  readonly seconds: number;
}

export interface SessionSummaryData {
  readonly plan: SessionPlan;
  readonly ms: number;
  readonly blocks: readonly { readonly exercise: Exercise; readonly answers: readonly boolean[] }[];
  /** Steps known of each discipline at the start. */
  readonly before: ReadonlyMap<string, number>;
  readonly assessed: readonly { readonly discipline: string; readonly rungs: readonly Rung[] }[];
}

const knownSteps = (): Map<string, number> => {
  const { doneOf } = readLevels(passedIds(training()));
  return new Map(disciplines().map((each) => [each.id, doneOf(each)]));
};

/** Looks for the level of a discipline, starting near that of the others. */
function startLadder(discipline: DisciplineInfo) {
  const { probesOf, doneOf } = readLevels(passedIds(training()));
  const probes = probesOf(discipline);
  const passed = passedIds(training());
  const unknown = probes.findIndex((step) => !isStepDone(step, passed));
  const others = disciplines()
    .filter(({ id }) => id !== discipline.id && training().journey.assessed.includes(id))
    .map((each) => doneOf(each) / each.steps.length);
  const start =
    doneOf(discipline) > 0
      ? unknown < 0
        ? probes.length - 1
        : unknown
      : startingRung(probes.length, others);
  return { discipline, probes, ladder: createLadder(probes.length, start), rungs: [] as Rung[] };
}

/** One exercise after another, without touching the screen in between. */
export function Session(props: {
  plan: SessionPlan;
  listening: Listening | null;
  onFinish: (summary: SessionSummaryData) => void;
}) {
  const { plan, listening } = props;
  type Text = Lesson["text"];
  type Stage =
    | { at: "intro"; exercise: Exercise | null; text?: Text | undefined }
    | { at: "playing"; exercise: Exercise; past: Past; limit: Limit; bpm?: number | undefined };
  const [stage, setStage] = createSignal<Stage>({ at: "intro", exercise: null });
  const before = knownSteps();
  const blocks: { exercise: Exercise; answers: readonly boolean[] }[] = [];
  const done: Block[] = [];
  /** Of the ones chosen, those that already had their turn, heard or not. */
  const visited = new Set<string>();
  const assessed: { discipline: string; rungs: Rung[] }[] = [];
  /** Exercises judged, of any discipline. */
  let judged = 0;
  let search: ReturnType<typeof startLadder> | null = null;
  let ms = 0;
  let closed = false;
  let cancelIntro = () => {};
  let goOn = () => {};
  /** Seconds until it starts, or 0 while the strings still ring. */
  const [left, setLeft] = createSignal<number | null>(null);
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

  const finish = () => props.onFinish({ plan, ms, blocks, before, assessed });

  function choose(list: readonly string[]): Exercise | undefined {
    if (list.length > 0) {
      return exerciseOf(nextChosen(candidatesOf(list), visited, done, Date.now())?.id ?? "");
    }
    const { candidates } = readLevels(passedIds(training()));
    const options = candidates(history());
    const goals = goalsOf(training()).flatMap((goal) =>
      goal.exercise && !goal.done && !done.some(({ id }) => id === goal.exercise?.id)
        ? [goal.exercise]
        : [],
    );
    const needsRest = done.at(-1)?.hard && options.some(({ passed }) => passed);
    if (goals[0] && !needsRest) return goals[0];
    return exerciseOf(chooseNext(options, done, Date.now())?.id ?? "");
  }

  /** The next thing to find out, or nothing once every level was found. */
  async function nextRung(): Promise<void> {
    setStage({ at: "intro", exercise: null });
    if (!search) {
      await refresh().catch(console.warn);
      if (closed || plan.kind !== "assess") return;
      const isFound = (id: string) => assessed.some(({ discipline }) => discipline === id);
      const left = plan.discipline ? [plan.discipline] : pendingDisciplines(training());
      const discipline = left.find(({ id }) => !isFound(id));
      if (!discipline) return finish();
      search = startLadder(discipline);
    }
    const { discipline, probes, ladder, rungs } = search;
    const at = ladder.next();
    const step = at === null ? undefined : probes[at];
    const exercise = exerciseOf(step?.exercise ?? "");
    if (!step || !exercise) {
      const top = probes[ladder.level() - 1];
      const known = top ? discipline.steps.slice(0, discipline.steps.indexOf(top) + 1) : [];
      assessed.push({ discipline: discipline.id, rungs });
      search = null;
      await saveLevel(discipline.id, known.map(stepKey));
      if (!closed) await nextRung();
      return;
    }
    const text = rungs.length === 0 ? discipline.measures : undefined;
    setStage({ at: "intro", exercise, text });
    const [past] = await Promise.all([loadPast(exercise), intro(exercise, text)]);
    const limit = { ms: Number.POSITIVE_INFINITY, answers: Number.POSITIVE_INFINITY, early: false };
    if (!closed) setStage({ at: "playing", exercise, past, limit, bpm: step.bpm });
  }

  function judge(exercise: Exercise, bpm: number | undefined, passed: boolean, result: Result) {
    if (!search) return;
    ms += result.ms;
    judged++;
    search.ladder.answer(passed);
    search.rungs.push({
      exercise: exercise.id,
      bpm: bpm ?? exercise.tempo?.bpm ?? null,
      passed,
      answers: result.answers.map(Number).join(""),
      seconds: Math.round(result.ms / 1000),
    });
    void nextRung();
  }

  async function next() {
    setStage({ at: "intro", exercise: null });
    await refresh().catch(console.warn);
    if (closed) return;
    if (plan.kind !== "daily") return;
    const { minutes, list } = plan;
    const pending = list.filter((id) => !visited.has(id)).length;
    // Only one was chosen: it is not cut in parts.
    const isAlone = list.length === 1;
    const whole = minutes === null ? Number.POSITIVE_INFINITY : minutes * 60_000 - ms;
    const limit = {
      ms: isAlone ? whole : blockLength(minutes, ms, pending),
      answers: Number.POSITIVE_INFINITY,
      early: !isAlone,
    };
    const exercise = limit.ms < SHORTEST_BLOCK ? undefined : choose(list);
    if (!exercise) return finish();
    visited.add(exercise.id);
    const lesson = newLesson(exercise);
    const text = lesson?.text;
    setStage({ at: "intro", exercise, text });
    const [past] = await Promise.all([loadPast(exercise), intro(exercise, text)]);
    if (lesson && !closed) markSeen(lesson);
    if (!closed) setStage({ at: "playing", exercise, past, limit });
  }

  async function intro(exercise: Exercise, text: Text | undefined) {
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
      const time = INTRO + (text ? readingTime(text) : 0);
      const tick = () => {
        const rest = time - (performance.now() - start);
        if (rest <= 0) return resolve();
        setLeft(Math.ceil(rest / 1000));
        timer = setTimeout(tick, rest % 1000 || 1000);
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      cancels.push(() => clearTimeout(timer));
      tick();
      goOn = resolve;
      if (!text || !listening) return;
      // Any note tells that it was read.
      const read = () => {
        if (performance.now() - start > INTRO) resolve();
      };
      cancels.push(listening.input.onNote(read), listenPlay(listening.input, read));
    });
    for (const cancel of cancels) cancel();
    setLeft(0);
    // The last note of the exercise before must not answer this one.
    if (listening && !closed) {
      await new Promise<void>((resolve) => {
        goOn = resolve;
        cancels.push(whenStill(listening, resolve, LAST_NOTE));
      });
    }
    setLeft(null);
  }

  const playing = () => {
    const now = stage();
    return now.at === "playing" ? now : undefined;
  };
  const coming = () => {
    const now = stage();
    return now.at === "intro" ? now.exercise : null;
  };
  const text = () => {
    const now = stage();
    return now.at === "intro" ? now.text : undefined;
  };
  void (plan.kind === "assess" ? nextRung() : next());

  return (
    <Switch
      fallback={
        <main class="stage poster">
          <header>
            <span>{coming() ? moduleName(coming()?.module ?? "fretboard") : "\u00a0"}</span>
            <IconButton icon="close" label={t().stop} onClick={finish} />
          </header>
          <section class="prompt" aria-live="polite">
            <p class="string-name">
              {done.length + judged === 0 ? t().startWith : t().nextExercise}
            </p>
            <h1 class="small">{coming()?.name[settings.language] ?? "\u00a0"}</h1>
            <Show when={text()}>
              {(each) => (
                <>
                  <Show when={plan.kind === "daily" && coming()} keyed>
                    {(exercise) => <LessonPicture exercise={exercise} />}
                  </Show>
                  <p class="lesson">{each()[settings.language]}</p>
                </>
              )}
            </Show>
            <Show when={left() !== null}>
              <p class="feedback">{left() ? t().startsIn(left() ?? 0) : t().mute}</p>
              <button type="button" onClick={() => goOn()}>
                {text() && listening ? t().playToStart : t().start}
              </button>
            </Show>
          </section>
          <footer>
            <Show when={listening}>
              <HandsFree
                skip={
                  plan.kind === "assess" ? (coming()?.tempo ? t().cannot : t().dontKnow) : undefined
                }
              />
            </Show>
          </footer>
        </main>
      }
    >
      <Match when={playing()} keyed>
        {({ exercise, past, limit, bpm }) => {
          const title = moduleName(exercise.module);
          const onVerdict = (passed: boolean, result: Result) =>
            judge(exercise, bpm, passed, result);
          const isAssessment = plan.kind === "assess";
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
                assess={
                  isAssessment ? { title, onVerdict, bpm: bpm ?? exercise.tempo.bpm } : undefined
                }
                onFinish={(_, result) => onFinish(result)}
              />
            );
          }
          return (
            <Practice
              {...{ exercise, past, limit, onLimit, onFinish, listening }}
              assess={isAssessment ? { title, onVerdict } : undefined}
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
  const { plan, ms, blocks, before, assessed } = props.summary;
  const [copied, setCopied] = createSignal(false);
  /** The same exercise may have come up several times. */
  const exercises = () => [...new Set(blocks.map(({ exercise }) => exercise))];
  const score = (exercise: Exercise) => {
    const answers = blocks.filter((each) => each.exercise === exercise).flatMap((b) => b.answers);
    return answers.length > 0 ? `${answers.filter(Boolean).length}/${answers.length}` : "";
  };
  const levels = () => readLevels(passedIds(training()));
  const raised = () =>
    plan.kind === "daily"
      ? disciplines().filter((each) => levels().doneOf(each) > (before.get(each.id) ?? 0))
      : [];
  const found = () =>
    assessed.flatMap(({ discipline }) => disciplines().filter(({ id }) => id === discipline));
  /** To find out where an evaluation went wrong. */
  const report = () =>
    JSON.stringify(
      {
        test: "level",
        platform: platform(),
        build: BUILD,
        instrument: settings.instrument,
        tuning: settings.tuningId,
        minutes: Math.round(ms / 6000) / 10,
        disciplines: assessed,
      },
      null,
      1,
    ).replace(/\n {4,}/g, " ");
  const goals = () => goalsOf(training());
  const title = () => {
    if (plan.kind === "assess") return assessed.length > 0 ? t().path : t().nothing;
    if (blocks.length === 0) return t().nothing;
    return t().minutes(Math.max(1, Math.round(ms / 60_000)));
  };
  return (
    <main class="setup">
      <h1>{title()}</h1>
      <For each={raised()}>
        {(each) => (
          <p class="news">
            {t().levelUp(moduleName(each.id), levels().doneOf(each), each.steps.length)}
          </p>
        )}
      </For>
      <For each={found()}>{(each) => <LevelBar discipline={each} />}</For>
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
        <Show when={plan.kind === "daily" || pendingDisciplines(training()).length > 0}>
          <button type="button" onClick={() => props.onAgain()}>
            {plan.kind === "daily" ? t().keepGoing : t().keepFinding}
          </button>
        </Show>
        <Show when={assessed.length > 0}>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(report());
              setCopied(true);
            }}
          >
            {copied() ? t().copied : t().copy}
          </button>
        </Show>
      </div>
    </main>
  );
}
