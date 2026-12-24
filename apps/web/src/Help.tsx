import { type Exercise, type Lesson, lessonOf } from "@bassup/content";
import { Show } from "solid-js";
import { setSettings, settings, t } from "./settings.ts";

/** The lesson of an exercise, the first time that its concept appears. */
export function newLesson({ id }: Exercise): Lesson | undefined {
  const lesson = lessonOf(id);
  return lesson && !settings.seen.includes(lesson.id) ? lesson : undefined;
}

export function markSeen({ id }: Lesson) {
  if (!settings.seen.includes(id)) setSettings("seen", [...settings.seen, id]);
}

/** Letters that are read in a second, without hurry. */
const READING = 15;
export const readingTime = (text: Lesson["text"]) =>
  (1000 * text[settings.language].length) / READING;

/** Explains what an exercise is about, at any time. */
export function HelpButton(props: { exercise: Exercise; onOpen?: () => void }) {
  let dialog: HTMLDialogElement | undefined;
  return (
    <Show when={lessonOf(props.exercise.id)}>
      {(lesson) => (
        <>
          <button
            type="button"
            class="help"
            aria-label={t().helpFor(props.exercise.name[settings.language])}
            onClick={() => {
              props.onOpen?.();
              dialog?.showModal();
            }}
          >
            ?
          </button>
          <dialog ref={dialog} aria-label={lesson().title[settings.language]}>
            <h2>{lesson().title[settings.language]}</h2>
            <p>{lesson().text[settings.language]}</p>
            <button type="button" class="primary" onClick={() => dialog?.close()}>
              {t().close}
            </button>
          </dialog>
        </>
      )}
    </Show>
  );
}

/** Before an exercise chosen by hand, when its concept is new. */
export function LessonScreen(props: { lesson: Lesson; onStart: () => void; onBack: () => void }) {
  return (
    <main class="setup">
      <h1>{props.lesson.title[settings.language]}</h1>
      <p>{props.lesson.text[settings.language]}</p>
      <div class="actions">
        <button
          type="button"
          class="primary"
          onClick={() => {
            markSeen(props.lesson);
            props.onStart();
          }}
        >
          {t().start}
        </button>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
      </div>
    </main>
  );
}
