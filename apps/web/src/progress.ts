import type { Exercise } from "@bassup/content";
import type { InstrumentKind } from "@bassup/core";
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
  type Journey,
  newId,
  type Overview,
  type Payload,
  type Profile,
  type Status,
} from "@bassup/db";
import { batch, createEffect, createSignal } from "solid-js";
import { clips } from "./clips.ts";
import type { Listening } from "./listen.ts";
import { passes } from "./passes.ts";
import {
  instrument,
  neckOptions,
  profileSettings,
  settings,
  tuning,
  useInstrument,
  useProfile,
} from "./settings.ts";
import { songs } from "./songs.ts";

const [status, setStatus] = createSignal<Status>("opening");
const [history, setHistory] = createSignal<readonly ExerciseHistory[]>([]);

/** Local midnight and what the player did before and after it. */
export interface Training {
  readonly since: number;
  readonly before: readonly ExerciseHistory[];
  readonly journey: Journey;
}
const midnight = () => new Date().setHours(0, 0, 0, 0);
const [training, setTraining] = createSignal<Training>({
  since: midnight(),
  before: [],
  journey: { passed: [], assessed: [], practised: [], days: [] },
});

const [profiles, setProfiles] = createSignal<readonly Profile[]>([]);

export { history, profiles, status, training };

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
/** Until then, the first time, nobody is practising yet. */
export const profileKnown = opened.catch(() => {}); // The status already tells.

export async function refresh() {
  if (status() !== "ready") return;
  await opened;
  const { profileId: id, instrument } = settings;
  const since = midnight();
  const [now, before, journey] = await Promise.all([
    store.history(id, instrument),
    store.history(id, instrument, since),
    store.journey(id, instrument, since),
  ]);
  if (id !== settings.profileId || instrument !== settings.instrument) return;
  batch(() => {
    setHistory(now);
    setTraining({ since, before, journey });
  });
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

/** The other instrument has its own progress. */
export function switchInstrument(kind: InstrumentKind) {
  batch(() => {
    useInstrument(kind);
    setHistory([]);
    setTraining((now) => ({
      ...now,
      before: [],
      journey: { passed: [], assessed: [], practised: [], days: now.journey.days },
    }));
  });
  void refresh();
}

export async function createProfile() {
  const id = newId();
  await store.append(createEvent("profile.created", id, null, { name: "" }));
  setProfiles(await store.profiles());
  switchProfile({ id, name: "", settings: null });
}

export async function deleteProfile() {
  await Promise.all([clips, songs, passes].map((kept) => kept.removeAll(settings.profileId)));
  await store.append(createEvent("profile.deleted", settings.profileId, null, {}));
  const all = await store.profiles();
  setProfiles(all);
  if (all[0]) switchProfile(all[0]);
}

export const overview = (): Promise<Overview> =>
  store.overview(settings.profileId, settings.instrument);

export const tempos = (profileId: string) => store.tempos(profileId, settings.instrument);

/** The progress of this profile, to open it on another device. */
export async function exportProgress(): Promise<Blob> {
  const backup = await store.exportProfile(settings.profileId);
  return new Blob([JSON.stringify(backup)], { type: "application/json" });
}

/** Adds the progress saved in a file. Returns how many attempts are new. */
export async function importProgress(file: Blob): Promise<number> {
  // The file is added to a profile, and the first time there is none yet.
  await opened;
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
  readonly passed: boolean;
  /** An evaluation found that it was known from before: nothing has to be taught. */
  readonly isEvaluated: boolean;
  readonly skills: ReadonlyMap<string, Skill>;
  readonly lastStep: LastStep | null;
  /** Series with metronome, oldest first. */
  readonly runs: readonly { readonly bpm: number; readonly clean: boolean }[];
}

/** Practice never waits for a database that is not there. */
export const NO_PAST: Past = {
  passed: false,
  isEvaluated: false,
  skills: new Map(),
  lastStep: null,
  runs: [],
};
/** The practice does not wait longer than this for what is saved, in milliseconds. */
const LONGEST_WAIT = 3000;

export async function loadPast(exercise: Exercise): Promise<Past> {
  if (status() !== "ready") return NO_PAST;
  const late = new Promise<Past>((resolve) => setTimeout(resolve, LONGEST_WAIT, NO_PAST));
  return Promise.race([readPast(exercise), late]).catch((error) => {
    console.error(error);
    return NO_PAST;
  });
}

async function readPast(exercise: Exercise): Promise<Past> {
  await opened;
  const { profileId: id, instrument } = settings;
  const [skills, lastStep, tempos, { passed }] = await Promise.all([
    store.skills(id, instrument),
    store.lastStep(id, instrument, exercise.id),
    store.tempos(id, instrument),
    store.journey(id, instrument, 0),
  ]);
  const own = passed.find(({ exerciseId }) => exerciseId === exercise.id);
  return {
    passed: own !== undefined,
    isEvaluated: own?.at === 0,
    skills,
    lastStep,
    runs: tempos.filter((run) => run.exerciseId === exercise.id),
  };
}

type Attempt = Pick<
  Payload<"attempt.recorded">,
  "step" | "partial" | "played" | "outcome" | "responseMs"
>;

export interface Session {
  attempt(asked: Step, result: Attempt): void;
  run(result: Omit<Payload<"run.recorded">, "exerciseId">): void;
  end(): void;
}

async function record<T extends EventType>(type: T, session: string | null, payload: Payload<T>) {
  // Created now, so it keeps its time even if it is saved later.
  const event = createEvent(type, "", session, payload);
  try {
    await opened;
    await store.append({ ...event, profileId: settings.profileId });
  } catch (error) {
    if (status() === "ready") setStatus("failed");
    console.warn("Not saved:", error);
  }
}

/** What an evaluation showed as known. */
export async function saveLevel(discipline: string, passed: readonly string[]) {
  await record("level.assessed", null, {
    instrument: settings.instrument,
    discipline,
    passed: [...passed],
  });
  await refresh();
}

/** Practice that the app did not listen to. */
export async function saveFollowed(exercise: Exercise, questions: number, ms: number) {
  if (questions === 0) return;
  await record("practice.followed", null, {
    instrument: settings.instrument,
    exerciseId: exercise.id,
    questions,
    ms: Math.round(ms),
  });
  await refresh();
}

/** A pass over a tablature: it adds to the day. */
export async function saveSong(result: Omit<Payload<"song.recorded">, "instrument">) {
  await record("song.recorded", null, { instrument: settings.instrument, ...result });
}

/** Saves a practice as it goes: closing the app loses nothing. */
export function startSession(exercise: Exercise, { input, noise, loudness }: Listening): Session {
  const id = newId();
  const tuned = tuning();
  const { maxFret, accidentals, skippedStrings, skippedNotes } = neckOptions(
    exercise,
  ) as Required<NeckOptions>;

  const save = <T extends EventType>(type: T, payload: Payload<T>) => record(type, id, payload);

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
    playing: loudness().playing,
    gate: loudness().gate,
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
