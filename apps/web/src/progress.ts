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
  type Overview,
  type Payload,
  type Profile,
  type Status,
} from "@bassup/db";
import { createEffect, createSignal } from "solid-js";
import type { Listening } from "./listen.ts";
import {
  instrument,
  neckOptions,
  profileSettings,
  settings,
  tuning,
  useProfile,
} from "./settings.ts";

const [status, setStatus] = createSignal<Status>("opening");
const [history, setHistory] = createSignal<readonly ExerciseHistory[]>([]);

const [profiles, setProfiles] = createSignal<readonly Profile[]>([]);

export { history, profiles, status };

const store = connectStore((now) => {
  setStatus(now);
  if (now === "ready") void refresh();
});
/** Resolves once there is a profile to save to. */
const opened = store.profiles().then((all) => {
  setProfiles(all);
  const [first] = all;
  if (first && !all.some(({ id }) => id === settings.profileId)) {
    useProfile(first.id, first.settings);
  }
});
opened.catch(() => {}); // The status already tells.

async function refresh() {
  await opened;
  setHistory(await store.history(settings.profileId));
}

async function updateProfile(payload: Payload<"profile.updated">) {
  await store.append(createEvent("profile.updated", settings.profileId, null, payload));
  setProfiles(await store.profiles());
}

/** Keeps a copy of the settings in the profile, to take them along. */
export function saveProfileSettings() {
  createEffect(() => {
    const active = profiles().find(({ id }) => id === settings.profileId);
    const now = profileSettings();
    if (!active || JSON.stringify(sorted(now)) === JSON.stringify(sorted(active.settings))) return;
    updateProfile({ settings: now }).catch(console.warn);
  });
}
const sorted = (all: object | null) =>
  all && Object.entries(all).toSorted(([a], [b]) => (a < b ? -1 : 1));

export const renameProfile = (name: string) => updateProfile({ name });

export function switchProfile({ id, settings: saved }: Profile) {
  useProfile(id, saved);
  void refresh();
}

export async function createProfile() {
  const id = newId();
  await store.append(createEvent("profile.created", id, null, { name: "" }));
  setProfiles(await store.profiles());
  switchProfile({ id, name: "", settings: null });
}

export async function deleteProfile() {
  await store.append(createEvent("profile.deleted", settings.profileId, null, {}));
  const all = await store.profiles();
  setProfiles(all);
  if (all[0]) switchProfile(all[0]);
}

export const overview = (): Promise<Overview> => store.overview(settings.profileId);

export const tempos = (profileId: string) => store.tempos(profileId);

/** The progress of this profile, to open it on another device. */
export async function exportProgress(): Promise<Blob> {
  const backup = await store.exportProfile(settings.profileId);
  return new Blob([JSON.stringify(backup)], { type: "application/json" });
}

/** Adds the progress saved in a file. Returns how many attempts are new. */
export async function importProgress(file: Blob): Promise<number> {
  const isNew = history().length === 0;
  const {
    added,
    profileId,
    settings: theirs,
  } = await store.importBackup(settings.profileId, JSON.parse(await file.text()));
  setProfiles(await store.profiles());
  // A device that was just set up takes the settings too.
  useProfile(profileId, isNew ? theirs : null);
  await refresh();
  return added;
}

/** What earlier sessions left for this one. */
export interface Past {
  readonly skills: ReadonlyMap<string, Skill>;
  readonly lastStep: LastStep | null;
  /** Series with metronome, oldest first. */
  readonly runs: readonly { readonly bpm: number; readonly clean: boolean }[];
}

/** Practice never waits for a database that is not there. */
export async function loadPast(exercise: Exercise): Promise<Past> {
  if (status() !== "ready") return { skills: new Map(), lastStep: null, runs: [] };
  await opened;
  const id = settings.profileId;
  const [skills, lastStep, tempos] = await Promise.all([
    store.skills(id),
    store.lastStep(id, exercise.id),
    store.tempos(id),
  ]);
  return { skills, lastStep, runs: tempos.filter((run) => run.exerciseId === exercise.id) };
}

type Attempt = Pick<Payload<"attempt.recorded">, "step" | "played" | "outcome" | "responseMs">;

export interface Session {
  attempt(asked: Step, result: Attempt): void;
  run(result: Omit<Payload<"run.recorded">, "exerciseId">): void;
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
      await opened;
      await store.append(make(settings.profileId));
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
    feedback: exercise.tempo ? "deferred" : "immediate",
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
    run: (result) => void save("run.recorded", { exerciseId: exercise.id, ...result }),
    end() {
      void save("session.ended", {});
      refresh().catch(() => {});
    },
  };
}

/** Asks the browser not to delete the progress when it needs space. */
export function keepProgress() {
  void navigator.storage?.persist?.();
}
