import { type DisciplineInfo, disciplineLibrary } from "@bassup/content";
import { For, Show } from "solid-js";
import { exerciseOf, passedIds, pendingDisciplines, readLevels } from "./plan.ts";
import { status, training } from "./progress.ts";
import { settings, t } from "./settings.ts";

type Step = DisciplineInfo["steps"][number];

const stepName = ({ exercise, bpm }: Step) => {
  const name = exerciseOf(exercise)?.name[settings.language] ?? "";
  return bpm === undefined ? name : `${name} · ${t().bpm(bpm)}`;
};

/** How far a discipline goes, and what comes next. */
export function LevelBar(props: { discipline: DisciplineInfo }) {
  const levels = () => readLevels(passedIds(training()));
  const states = () => levels().statesOf(props.discipline);
  const next = () => props.discipline.steps[states().indexOf("open")];
  return (
    <div class="level-bar">
      <h2>{t().modules[props.discipline.id]}</h2>
      <small>
        {t().stepsKnown(levels().doneOf(props.discipline), props.discipline.steps.length)}
      </small>
      <ol aria-hidden="true">
        <For each={states()}>{(state) => <li class={state} />}</For>
      </ol>
      <Show when={next()}>
        {(step) => (
          <p>
            {t().whatIsNext}: {stepName(step())}
          </p>
        )}
      </Show>
    </div>
  );
}

/** The level of each discipline. They go on separately. */
export function Levels(props: {
  /** Without a discipline, all those that were not evaluated yet. */
  onAssess: (discipline: DisciplineInfo | null) => void;
  onBack: () => void;
}) {
  const levels = () => readLevels(passedIds(training()));
  const pending = () => pendingDisciplines(training());
  const isAssessed = ({ id }: DisciplineInfo) => training().journey.assessed.includes(id);
  return (
    <main class="setup">
      <h1>{t().path}</h1>
      <Show when={pending().length > 0}>
        <div class="actions">
          <button
            type="button"
            class="primary"
            disabled={status() !== "ready"}
            onClick={() => props.onAssess(null)}
          >
            {training().journey.assessed.length > 0 ? t().keepFinding : t().findLevel}
          </button>
          <small>{t().findLevelHint}</small>
        </div>
      </Show>
      <ul class="path">
        <For each={disciplineLibrary}>
          {(discipline) => (
            <li>
              <LevelBar discipline={discipline} />
              <small>{discipline.measures[settings.language]}</small>
              <details>
                <summary>{t().allSteps}</summary>
                <ul class="list">
                  <For each={discipline.steps}>
                    {(step, i) => {
                      const state = () => levels().statesOf(discipline)[i()] ?? "locked";
                      return (
                        <li class={state()}>
                          <span role="img" aria-label={t().stepStates[state()]}>
                            {{ done: "✓", open: "→", locked: "○" }[state()]}
                          </span>
                          {stepName(step)}
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </details>
              <Show when={levels().probesOf(discipline).length > 0}>
                <button
                  type="button"
                  disabled={status() !== "ready"}
                  aria-label={`${isAssessed(discipline) ? t().assessAgain : t().assessOne}: ${t().modules[discipline.id]}`}
                  onClick={() => props.onAssess(discipline)}
                >
                  {isAssessed(discipline) ? t().assessAgain : t().assessOne}
                </button>
              </Show>
            </li>
          )}
        </For>
      </ul>
      <p>{t().pathHint}</p>
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}
