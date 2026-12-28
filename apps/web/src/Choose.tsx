import type { DisciplineInfo, Exercise } from "@bassup/content";
import { inTurns, roomFor } from "@bassup/core";
import { createMemo, createSignal, For, Show } from "solid-js";
import { Icon } from "./icons.tsx";
import { moduleName } from "./names.ts";
import { disciplines, exerciseOf, fixedFor, isPlayable, recentScore, weakest } from "./plan.ts";
import { Inner } from "./Shell.tsx";
import { settings, t } from "./settings.ts";

/** Of the weakest: more than this is a catalogue, and there is one for each discipline. */
const SHOWN = 9;

/** Before a session: what is needed most, and what the player feels like practising. */
export function Choose(props: {
  /** Nothing when the app chooses. */
  onStart: (list: readonly string[]) => void;
  onBack: () => void;
}) {
  const [shown, setShown] = createSignal<DisciplineInfo | null>(null);
  const [chosen, setChosen] = createSignal<readonly string[]>([]);
  const fixed = createMemo(() => fixedFor(settings.minutes));
  const room = () => roomFor(settings.minutes) - fixed().length;
  const ranked = createMemo(weakest);
  const options = createMemo((): Exercise[] => {
    const discipline = shown();
    const all = discipline
      ? [...new Set(discipline.steps.map(({ exercise }) => exercise))].flatMap((id) => {
          const exercise = exerciseOf(id);
          return exercise && isPlayable(exercise) ? [exercise] : [];
        })
      : ranked();
    const free = all.filter((each) => !fixed().includes(each));
    return discipline ? free : free.slice(0, SHOWN);
  });
  const isChosen = ({ id }: Exercise) => chosen().includes(id);
  const toggle = (exercise: Exercise) =>
    setChosen((now) =>
      isChosen(exercise) ? now.filter((id) => id !== exercise.id) : [...now, exercise.id],
    );
  const length = () => (settings.minutes === null ? t().noLimit : t().minutes(settings.minutes));
  const start = () =>
    props.onStart(
      chosen().length > 0
        ? inTurns(
            fixed().map(({ id }) => id),
            chosen(),
          )
        : [],
    );
  /** How it goes, and what it is about when they are mixed. */
  const about = (exercise: Exercise, mixed: boolean) => {
    const score = recentScore(exercise);
    const how = score === undefined ? t().neverPlayed : t().goesRight(score);
    return mixed ? `${moduleName(exercise.module)} · ${how}` : how;
  };
  const filter = (discipline: DisciplineInfo | null) => (
    <button
      type="button"
      aria-pressed={shown() === discipline}
      onClick={() => setShown(discipline)}
    >
      {discipline ? moduleName(discipline.id) : t().weakOnes}
    </button>
  );
  return (
    <Inner class="choose" title={t().chooseToday} onBack={props.onBack}>
      <Show when={fixed().length > 0}>
        <h2>{t().fixedToday}</h2>
        <ul class="tested fixed">
          <For each={fixed()}>
            {(exercise) => (
              <li>
                <Icon name="target" />
                <span>
                  {exercise.name[settings.language]}
                  <small>{about(exercise, true)}</small>
                </span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="row">
        <h2>{t().yourChoice}</h2>
        <p role="status">
          {chosen().length === 0
            ? t().orTheApp
            : t().chosenCount(chosen().length, Number.isFinite(room()) ? room() : null)}
        </p>
      </div>
      <fieldset class="scroll filters">
        <legend class="hidden-text">{t().whatToSee}</legend>
        {filter(null)}
        <For each={disciplines()}>{(each) => filter(each)}</For>
      </fieldset>
      <ul class="tested">
        <For each={options()}>
          {(exercise) => (
            <li>
              <button
                type="button"
                class="open"
                aria-pressed={isChosen(exercise)}
                disabled={!isChosen(exercise) && chosen().length >= room()}
                onClick={() => toggle(exercise)}
              >
                <span>{exercise.name[settings.language]}</span>
                <small>{about(exercise, shown() === null)}</small>
              </button>
            </li>
          )}
        </For>
      </ul>
      <div class="actions">
        <button
          type="button"
          class="primary huge"
          aria-label={`${t().start}: ${length()}`}
          onClick={start}
        >
          <Icon name="start" />
          {settings.minutes === null ? "∞" : length()}
        </button>
      </div>
    </Inner>
  );
}
