import type { Exercise } from "@bassup/content";
import { type Lesson, markSeen } from "./Help.tsx";
import { LessonPicture } from "./LessonPicture.tsx";
import { settings, t } from "./settings.ts";

/** Before an exercise chosen by hand, when its concept is new. */
export function LessonScreen(props: {
  lesson: Lesson;
  exercise: Exercise;
  onStart: () => void;
  onBack: () => void;
}) {
  return (
    <main class="setup teaching">
      <h1>{props.lesson.title[settings.language]}</h1>
      <LessonPicture exercise={props.exercise} sounds />
      <p class="lesson">{props.lesson.text[settings.language]}</p>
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
