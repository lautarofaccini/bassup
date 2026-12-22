import type { Exercise } from "@bassup/content";
import {
  type ExerciseHistory,
  formatNote,
  itemKey,
  type LastStep,
  type NeckOptions,
  type Skill,
  type Step,
} from "@bassup/core";
import {
  connectStore,
  createEvent,
  type EventType,
  newId,
  type Payload,
  type Status,
} from "@bassup/db";
import { createSignal } from "solid-js";
import type { Listening } from "./listen.ts";
import { instrument, neckOptions, tuning } from "./settings.ts";

const [status, setStatus] = createSignal<Status>("opening");
const [history, setHistory] = createSignal<readonly ExerciseHistory[]>([]);

export { history, status };

const store = connectStore((now) => {
  setStatus(now);
  if (now === "ready") void refresh();
});
const profile = store.profile();
profile.catch(() => {}); // The status already tells.

async function refresh() {
  setHistory(await store.history(await profile));
}

/** What earlier sessions left for this one. */
export interface Past {
  readonly skills: ReadonlyMap<string, Skill>;
  readonly lastStep: LastStep | null;
}

/** Practice never waits for a database that is not there. */
export async function loadPast(exercise: Exercise): Promise<Past> {
  if (status() !== "ready") return { skills: new Map(), lastStep: null };
  const id = await profile;
  const [skills, lastStep] = await Promise.all([store.skills(id), store.lastStep(id, exercise.id)]);
  return { skills, lastStep };
}

type Attempt = Pick<Payload<"attempt.recorded">, "step" | "played" | "outcome" | "responseMs">;

export interface Session {
  attempt(asked: Step, result: Attempt): void;
  end(): void;
}

/** Saves a practice as it goes: closing the app loses nothing. */
export function startSession(exercise: Exercise, { input, noise, loudness }: Listening): Session {
  const id = newId();
  const tuned = tuning();
  const { maxFret, accidentals, skippedStrings, skippedNotes } =
    neckOptions() as Required<NeckOptions>;

  async function save<T extends EventType>(type: T, payload: Payload<T>) {
    // Created now, so it keeps its time even if it is saved later.
    const make = (profileId: string) => ({ ...event, profileId });
    const event = createEvent(type, "", id, payload);
    try {
      await store.append(make(await profile));
    } catch (error) {
      if (status() === "ready") setStatus("failed");
      console.warn("Not saved:", error);
    }
  }

  void save("session.started", {
    exerciseId: exercise.id,
    instrument: instrument(),
    tuning: { strings: tuned.strings.map(formatNote), a4Hz: tuned.a4Hz },
    options: {
      maxFret,
      accidentals,
      skippedStrings: [...skippedStrings],
      skippedNotes: [...skippedNotes],
    },
    feedback: "immediate",
  });
  void save("calibration.recorded", {
    engine: input.report().engine,
    noise: noise.noise,
    playing: loudness.playing,
    gate: loudness.gate,
  });
  return {
    attempt(asked, result) {
      const { string, pitchClass, pattern, root } = asked;
      void save("attempt.recorded", {
        exerciseId: exercise.id,
        itemKey: itemKey(exercise, tuned, asked),
        expected: { string, pitchClass, pattern, root },
        ...result,
      });
    },
    end() {
      void save("session.ended", {});
      void profile.then(refresh, () => {});
    },
  };
}

/** Asks the browser not to delete the progress when it needs space. */
export function keepProgress() {
  void navigator.storage?.persist?.();
}
