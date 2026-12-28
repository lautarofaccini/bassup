import { exerciseLibrary, patternName } from "@bassup/content";
import {
  degreeName,
  type Level,
  levelOf,
  noteItem,
  pitchClassName,
  pitchClassOf,
  tempoAfter,
} from "@bassup/core";
import type { Overview } from "@bassup/db";
import { createMemo, createResource, createSignal, For, Show } from "solid-js";
import { Choice } from "./fields.tsx";
import { saveFiles } from "./files.ts";
import { chordTitle, moduleName, noteName, shortName, stringName } from "./names.ts";
import {
  createProfile,
  deleteProfile,
  exportProgress,
  history,
  importProgress,
  overview,
  profiles,
  renameProfile,
  switchProfile,
  tempos,
} from "./progress.ts";
import { Inner } from "./Shell.tsx";
import { settings, t, tuning } from "./settings.ts";

const DAY = 86_400_000;
const LEVELS = ["none", "failed", "learning", "known"] as const;
const FRETS = Array.from({ length: 13 }, (_, fret) => fret);

type Item = Overview["items"][number];

function week({ days }: Overview) {
  const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60_000) / DAY);
  const latest = days.filter(({ day }) => day > today - 7);
  const sum = (field: "asked" | "right" | "ms") =>
    latest.reduce((total, day) => total + day[field], 0);
  return {
    days: latest.length,
    minutes: Math.max(1, Math.round(sum("ms") / 60_000)),
    asked: sum("asked"),
    right: sum("right"),
  };
}

/** "4th string: E, C", or "Major scale: 3". Null when it is of another tuning. */
function itemName(key: string): string | null {
  const [kind, first = "", second = "", octave] = key.split(":");
  if (kind === "pattern" || kind === "ear" || kind === "theory") {
    const prefix = kind === "pattern" ? "" : `${moduleName(kind)}, `;
    return `${prefix}${patternName(first)?.[settings.language] ?? first}: ${degreeName(Number(second))}`;
  }
  if (kind === "chord") return chordTitle(Number(first), second);
  const string = tuning().strings.findIndex(({ midi }) => String(midi) === first);
  if (kind !== "string" || string < 0) return null;
  const name = `${stringName(string)}, ${noteName(Number(second))}`;
  if (!octave) return name;
  const fret = pitchClassOf(Number(second) - Number(first)) + 12 * Number(octave);
  return `${name} (${t().atFret(fret)})`;
}

/** The ones that fail the most now, by name. */
const weakest = ({ items }: Overview) =>
  items
    .filter(({ box }) => box === 0)
    .toSorted((a, b) => a.right / a.asked - b.right / b.asked)
    .flatMap((item) => {
      const name = itemName(item.itemKey);
      return name ? [`${name} (${item.right}/${item.asked})`] : [];
    })
    .slice(0, 6);

/** Short text for a teacher or a chat. */
function summary(all: Overview): string {
  const { days, minutes, asked, right } = week(all);
  const exercises = history().flatMap((past) => {
    const found = exerciseLibrary.find(({ id }) => id === past.exerciseId);
    const percent = Math.round((100 * past.right) / past.asked);
    return found && past.asked > 0 ? [`${found.name[settings.language]}: ${percent} %`] : [];
  });
  const weak = weakest(all);
  return [
    `Bassup · ${t().instruments[settings.instrument]}`,
    days > 0 ? `${t().week(days, minutes)}. ${t().score(right, asked)}.` : t().weekNone,
    ...exercises.map((line) => `- ${line}`),
    ...(weak.length > 0 ? [`${t().weakest}: ${weak.join("; ")}`] : []),
  ].join("\n");
}

function NeckLevels(props: { items: ReadonlyMap<string, Item> }) {
  const levelAt = (string: number, fret: number): Level | "none" => {
    const midi = (tuning().strings[string]?.midi ?? 0) + fret;
    const note = [tuning(), string, pitchClassOf(midi)] as const;
    const item = props.items.get(noteItem(...note, midi)) ?? props.items.get(noteItem(...note));
    return item ? levelOf(item) : "none";
  };
  const noteAt = (string: number, fret: number) =>
    pitchClassName(
      pitchClassOf((tuning().strings[string]?.midi ?? 0) + fret),
      settings.notation === "latin" ? "latin" : "american",
      settings.spelling,
    ).replace(/^.*\//, "");
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, also with the keyboard.
    <section class="scroll" aria-label={t().neckNotes} tabindex="0">
      <table class="levels">
        <thead>
          <tr>
            <td />
            <For each={FRETS}>{(fret) => <th scope="col">{fret}</th>}</For>
          </tr>
        </thead>
        <tbody>
          <For
            each={tuning()
              .strings.map((note, string) => ({ note, string }))
              .toReversed()}
          >
            {({ note, string }) => (
              <tr>
                <th scope="row">{shortName(note)}</th>
                <For each={FRETS}>
                  {(fret) => (
                    <td class={levelAt(string, fret)} title={t().levels[levelAt(string, fret)]}>
                      {noteAt(string, fret)}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <p class="legend">
        <For each={LEVELS}>{(level) => <span class={level}>{t().levels[level]}</span>}</For>
      </p>
    </section>
  );
}

function Patterns(props: { items: readonly Item[]; kind: "pattern" | "ear" | "theory" }) {
  const groups = () => {
    const all = new Map<string, Map<string, { semitones: number; item: Item }>>();
    for (const item of props.items) {
      const [kind, pattern = "", key] = item.itemKey.split(":");
      if (kind !== props.kind) continue;
      const semitones = Number(key);
      const degrees = all.get(pattern) ?? new Map();
      all.set(pattern, degrees);
      // A scale has the same degree in several octaves: the one that is known the least counts.
      const name = degreeName(semitones);
      const known = degrees.get(name);
      if (known && LEVELS.indexOf(levelOf(known.item)) <= LEVELS.indexOf(levelOf(item))) continue;
      degrees.set(name, {
        semitones: known ? Math.min(known.semitones, semitones) : semitones,
        item,
      });
    }
    return [...all].map(([pattern, degrees]) => [pattern, [...degrees.values()]] as const);
  };
  return (
    <For each={groups()}>
      {([pattern, degrees]) => (
        <p class="legend">
          {patternName(pattern)?.[settings.language]}
          <For each={degrees.toSorted((a, b) => a.semitones - b.semitones)}>
            {({ semitones, item }) => (
              <span class={levelOf(item)} title={t().levels[levelOf(item)]}>
                {degreeName(semitones)}
              </span>
            )}
          </For>
        </p>
      )}
    </For>
  );
}

function Chords(props: { items: readonly Item[] }) {
  const known = () =>
    props.items.flatMap((item) => {
      const [kind, root, chord = ""] = item.itemKey.split(":");
      return kind === "chord" ? [{ name: chordTitle(Number(root), chord), item }] : [];
    });
  return (
    <Show when={known().length > 0}>
      <h2>{moduleName("chords")}</h2>
      <p class="legend">
        <For each={known()}>
          {({ name, item }) => (
            <span class={levelOf(item)} title={t().levels[levelOf(item)]}>
              {name}
            </span>
          )}
        </For>
      </p>
    </Show>
  );
}

/** The tempo that each exercise is at. */
function Tempos() {
  const [runs] = createResource(() => settings.profileId, tempos);
  const reached = () =>
    exerciseLibrary.flatMap(({ id, name, tempo }) => {
      const own = runs()?.filter((run) => run.exerciseId === id) ?? [];
      if (!tempo || own.length === 0) return [];
      return `${name[settings.language]}: ${t().bpm(tempoAfter(tempo.bpm, own).bpm)}`;
    });
  return (
    <Show when={reached().length > 0}>
      <h2>{t().tempos}</h2>
      <For each={reached()}>{(text) => <p>{text}</p>}</For>
    </Show>
  );
}

/** What the player knows of the neck and of each pattern. */
export function Known(props: { onBack: () => void }) {
  const [all] = createResource(() => settings.profileId, overview);
  const [isCopied, setIsCopied] = createSignal(false);
  const byKey = () => new Map(all()?.items.map((item) => [item.itemKey, item]));
  return (
    <Inner title={t().whatIKnow} onBack={props.onBack}>
      <Show when={all()}>
        {(now) => (
          <>
            <p>
              {week(now()).days > 0
                ? t().week(week(now()).days, week(now()).minutes)
                : t().weekNone}
            </p>
            <h2>{t().neckNotes}</h2>
            <NeckLevels items={byKey()} />
            <Patterns items={now().items} kind="pattern" />
            <Chords items={now().items} />
            <For each={["ear", "theory"] as const}>
              {(kind) => (
                <Show when={now().items.some(({ itemKey }) => itemKey.startsWith(`${kind}:`))}>
                  <h2>{moduleName(kind)}</h2>
                  <Patterns items={now().items} kind={kind} />
                </Show>
              )}
            </For>
            <Tempos />
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(summary(now()));
                setIsCopied(true);
              }}
            >
              {isCopied() ? t().copied : t().copySummary}
            </button>
          </>
        )}
      </Show>
    </Inner>
  );
}

/** Whose progress it is, and how to take it somewhere else. */
export function ProfileScreen(props: { onBack: () => void }) {
  const [message, setMessage] = createSignal("");
  const [deleting, setDeleting] = createSignal(false);
  let picker: HTMLInputElement | undefined;
  const active = () => profiles().find(({ id }) => id === settings.profileId);
  // Only changes with the name, not each time that something is saved: that
  // would erase what is being typed.
  const name = createMemo(() => active()?.name ?? "");

  async function open(file: File | undefined) {
    if (!file) return;
    try {
      setMessage(t().imported(await importProgress(file)));
    } catch (error) {
      console.warn(error);
      setMessage(t().notABackup);
    }
  }

  return (
    <Inner title={t().profile} onBack={props.onBack}>
      <form onSubmit={(event) => event.preventDefault()}>
        <Choice
          label={t().profile}
          value={settings.profileId}
          options={profiles().map(({ id, name }) => [id, name || t().unnamed] as const)}
          onChange={(id) => {
            const chosen = profiles().find((each) => each.id === id);
            if (chosen) switchProfile(chosen);
          }}
        />
        <label>
          {t().name}
          <input
            type="text"
            maxLength={40}
            value={name()}
            onChange={(event) => void renameProfile(event.currentTarget.value.trim())}
          />
        </label>
        <button type="button" onClick={() => void createProfile()}>
          {t().newProfile}
        </button>
        <Show
          when={deleting()}
          fallback={
            <button type="button" onClick={() => setDeleting(true)}>
              {t().deleteProfile}
            </button>
          }
        >
          <p class="error">{t().deleteWarning}</p>
          <button
            type="button"
            class="error"
            onClick={() => {
              setDeleting(false);
              void deleteProfile();
            }}
          >
            {t().deleteConfirm}
          </button>
          <button type="button" onClick={() => setDeleting(false)}>
            {t().cancel}
          </button>
        </Show>
      </form>
      <h2>{t().otherDevices}</h2>
      <div class="actions">
        <button
          type="button"
          onClick={async () => {
            const date = new Date().toISOString().slice(0, 10);
            const file = { name: `bassup-${date}.json`, blob: await exportProgress() };
            const saved = await saveFiles([file]);
            if (saved) setMessage(saved.folder ? t().savedIn(saved.folder) : t().saved);
          }}
        >
          {t().exportProgress}
        </button>
        <button type="button" onClick={() => picker?.click()}>
          {t().importProgress}
        </button>
        <input
          ref={(element) => {
            picker = element;
          }}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            void open(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        <p role="status">{message()}</p>
      </div>
    </Inner>
  );
}
