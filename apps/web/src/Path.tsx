import type { DisciplineInfo, Exercise } from "@bassup/content";
import { createMemo, createRoot, createSignal, For, Show } from "solid-js";
import { HelpButton } from "./Help.tsx";
import { Icon, IconButton } from "./icons.tsx";
import { moduleName } from "./names.ts";
import {
  disciplines,
  exerciseOf,
  isPlayable,
  passedIds,
  pendingDisciplines,
  readLevels,
  recentScore,
} from "./plan.ts";
import { status, training } from "./progress.ts";
import { type Moves, PlaceScreen } from "./Shell.tsx";
import { settings, t } from "./settings.ts";

type Step = DisciplineInfo["steps"][number];

const stepName = ({ exercise, bpm }: Step) => {
  const name = exerciseOf(exercise)?.name[settings.language] ?? "";
  return bpm === undefined ? name : `${name} · ${t().bpm(bpm)}`;
};

/** Every step asks for them. */
const levels = createRoot(() => createMemo(() => readLevels(passedIds(training()))));
const known = (discipline: DisciplineInfo) =>
  t().stepsKnown(levels().doneOf(discipline), discipline.steps.length);

/** How far a discipline goes: a string with a dot for each step. */
export function LevelBar(props: { discipline: DisciplineInfo }) {
  return (
    <div class="level-bar">
      <h2>{moduleName(props.discipline.id)}</h2>
      <Track discipline={props.discipline} />
    </div>
  );
}

function Track(props: { discipline: DisciplineInfo; thick?: number }) {
  return (
    <span role="img" aria-label={known(props.discipline)}>
      <ol class="track" style={{ "--thick": `${props.thick ?? 4}px` }} aria-hidden="true">
        <For each={levels().statesOf(props.discipline)}>{(state) => <li class={state} />}</For>
      </ol>
    </span>
  );
}

/** The disciplines as strings and their steps as frets. Any of them can be played. */
export function Path(
  props: Moves & {
    onPractice: (exercise: Exercise) => void;
    /** Without a discipline, all those that were not evaluated yet. */
    onAssess: (discipline: DisciplineInfo | null) => void;
    onKnown: () => void;
  },
) {
  const open = () => {
    const found = disciplines().find(({ id }) => id === chosen().discipline);
    return (found ?? disciplines()[0])?.id;
  };
  const picked = () => (open() === chosen().discipline ? chosen().step : null);
  const choose = (discipline: string, step: number | null) => setChosen({ discipline, step });
  const isAssessed = ({ id }: DisciplineInfo) => training().journey.assessed.includes(id);
  const opened = (discipline: DisciplineInfo) => {
    const states = () => levels().statesOf(discipline);
    const at = () => picked() ?? Math.max(0, states().indexOf("open"));
    const step = () => discipline.steps[at()];
    const exercise = () => exerciseOf(step()?.exercise ?? "");
    const assessName = () =>
      `${isAssessed(discipline) ? t().assessAgain : t().assessOne}: ${moduleName(discipline.id)}`;
    return (
      <section class="opened">
        <div class="row">
          <h2>{moduleName(discipline.id)}</h2>
          <Show when={levels().probesOf(discipline).length > 0}>
            <IconButton
              icon="target"
              label={assessName()}
              disabled={status() !== "ready"}
              onClick={() => props.onAssess(discipline)}
            />
          </Show>
        </div>
        <ol class="track" style={{ "--thick": "5px" }}>
          <For each={discipline.steps}>
            {(each, i) => (
              <li class={states()[i()] ?? "locked"}>
                <button
                  type="button"
                  aria-label={`${stepName(each)}: ${t().stepStates[states()[i()] ?? "locked"]}`}
                  aria-pressed={at() === i()}
                  onClick={() => choose(discipline.id, i())}
                >
                  <Show when={states()[i()] === "done"}>
                    <Icon name="check" />
                  </Show>
                </button>
              </li>
            )}
          </For>
        </ol>
        <Show when={exercise()} keyed>
          {(now) => (
            <div class="row chosen-step">
              <p>
                {stepName(step() as Step)}
                <Show when={recentScore(now) !== undefined}>
                  {" "}
                  <small>{recentScore(now)} %</small>
                </Show>
              </p>
              <HelpButton exercise={now} />
              <IconButton
                icon="start"
                class="primary"
                label={t().practise(now.name[settings.language])}
                disabled={status() === "opening" || !isPlayable(now)}
                onClick={() => props.onPractice(now)}
              />
            </div>
          )}
        </Show>
      </section>
    );
  };
  return (
    <PlaceScreen
      at="path"
      onGo={props.onGo}
      onTune={props.onTune}
      onInstrument={props.onInstrument}
    >
      <Show when={pendingDisciplines(training()).length > 0}>
        <button
          type="button"
          class="wide"
          disabled={status() !== "ready"}
          onClick={() => props.onAssess(null)}
        >
          <Icon name="target" />
          {training().journey.assessed.length > 0 ? t().keepFinding : t().findLevel}
        </button>
      </Show>
      <ul class="disciplines">
        <For each={disciplines()}>
          {(discipline, i) => (
            <li>
              <Show
                when={open() === discipline.id}
                fallback={
                  <button
                    type="button"
                    class="closed"
                    aria-label={`${moduleName(discipline.id)}: ${known(discipline)}`}
                    onClick={() => choose(discipline.id, null)}
                  >
                    {moduleName(discipline.id)}
                    <Track discipline={discipline} thick={3 + i() * 0.5} />
                  </button>
                }
              >
                {opened(discipline)}
              </Show>
            </li>
          )}
        </For>
      </ul>
      <button type="button" class="wide" disabled={status() !== "ready"} onClick={props.onKnown}>
        <Icon name="eye" />
        {t().whatIKnow}
      </button>
    </PlaceScreen>
  );
}

/** After an exercise it comes back to where it was. */
const [chosen, setChosen] = createSignal<{ discipline: string; step: number | null }>({
  discipline: "",
  step: null,
});
