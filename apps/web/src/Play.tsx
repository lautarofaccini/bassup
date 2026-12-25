import type { InstrumentKind } from "@bassup/core";
import type { Part, ReadScore } from "@bassup/scores";
import { createResource, createSignal, For, Show } from "solid-js";
import { type Clip, clips } from "./clips.ts";
import { ImproviseCard } from "./Improvise.tsx";
import { Icon, IconButton } from "./icons.tsx";
import { profileKnown } from "./progress.ts";
import { type Moves, PlaceScreen } from "./Shell.tsx";
import { settings, t } from "./settings.ts";
import { type KeptSong, newSong, readFile, songs } from "./songs.ts";

const FORMATS = ".gp,.gp3,.gp4,.gp5,.gpx,.xml,.musicxml,.mxl,.txt,.tab";
/** String and fret of each number of the drawing, one column after the other. */
const RIFF: Record<InstrumentKind, readonly (readonly (readonly [number, number])[])[]> = {
  bass: [[[3, 3]], [[3, 5]], [[2, 3]], [[2, 5]], [[1, 2]], [[1, 5]]],
  guitar: [
    [
      [3, 2],
      [4, 2],
      [5, 0],
    ],
    [[3, 5]],
    [[2, 4]],
    [
      [1, 5],
      [2, 5],
      [3, 5],
    ],
    [[2, 4]],
    [[3, 5]],
  ],
};
const DRAWN: Record<InstrumentKind, number> = { bass: 4, guitar: 6 };

const orNone = <T,>(read: Promise<T[]>) =>
  read.catch((error) => {
    console.warn(error);
    return [];
  });

/** The first ones that were kept, all for bass, do not say it. */
const isOwn = ({ instrument = "bass" }: { instrument?: InstrumentKind | undefined }) =>
  instrument === settings.instrument;

function Drawing() {
  const strings = () => DRAWN[settings.instrument];
  return (
    <svg class="riff" viewBox={`0 0 350 ${4 + 20 * strings()}`} aria-hidden="true">
      <For each={Array.from({ length: strings() }, (_, i) => i)}>
        {(i) => (
          <line
            x1="0"
            x2="350"
            y1={12 + i * 20}
            y2={12 + i * 20}
            stroke-width={2 + (3 * i) / (strings() - 1)}
          />
        )}
      </For>
      <For each={RIFF[settings.instrument]}>
        {(column, i) => (
          <For each={column}>
            {([string, fret]) => (
              <>
                <rect x={14 + i() * 60} y={string * 20} width="26" height="24" />
                <text x={27 + i() * 60} y={string * 20 + 19}>
                  {fret}
                </text>
              </>
            )}
          </For>
        )}
      </For>
    </svg>
  );
}

/** Making music: improvising, and the tablatures. What is kept is a single list. */
export function Play(
  props: Moves & {
    error: string | undefined;
    onImprovise: () => void;
    onOpenSong: (song: KeptSong) => void;
    onOpenClip: (clip: Clip) => void;
  },
) {
  const profile = () => [settings.profileId] as const;
  const [kept, { refetch: readSongs }] = createResource(profile, ([id]) => orNone(songs.of(id)));
  const [improvised, { refetch: readClips }] = createResource(profile, ([id]) =>
    orNone(clips.of(id)),
  );
  const [state, setState] = createSignal<"idle" | "reading" | "empty" | "failed">("idle");
  /** A file with more than one instrument. */
  const [score, setScore] = createSignal<ReadScore | null>(null);
  const [deleting, setDeleting] = createSignal<string | null>(null);
  let picker: HTMLInputElement | undefined;

  async function read(file: File | undefined) {
    if (!file) return;
    setScore(null);
    setState("reading");
    try {
      const found = await readFile(file);
      if (!found) return setState("empty");
      const own = found.parts.filter(({ instrument }) => instrument === settings.instrument);
      const [only] = own.length > 0 ? own : found.parts;
      if (only && (own.length === 1 || found.parts.length === 1)) await add(found, only);
      else setScore(found);
      setState("idle");
    } catch (error) {
      console.warn(error);
      setState("failed");
    }
  }
  async function add({ title }: ReadScore, { song }: Part) {
    await profileKnown;
    const id = crypto.randomUUID();
    const added = newSong(title, song, { id, profileId: settings.profileId, at: Date.now() });
    await songs.save(added);
    props.onOpenSong(added);
  }
  const choose = (part: Part) => {
    const from = score();
    if (!from) return;
    add(from, part).catch((error) => {
      console.warn(error);
      setState("failed");
    });
  };
  const all = () =>
    [
      // Practising an improvisation keeps its place, and it is still the same thing.
      ...(kept() ?? [])
        .filter((song) => isOwn(song) && !improvised()?.some(({ id }) => id === song.id))
        .map((song) => ({
          id: song.id,
          at: song.at,
          name: song.name,
          bars: song.song.bars.length,
          icon: "tab" as const,
          open: () => props.onOpenSong(song),
          remove: () => songs.remove(song.id).then(readSongs),
        })),
      ...(improvised() ?? []).filter(isOwn).map((clip) => ({
        id: clip.id,
        at: clip.at,
        name: clip.name,
        bars: clip.bars,
        icon: "play" as const,
        open: () => props.onOpenClip(clip),
        remove: async () => {
          await songs.remove(clip.id);
          await clips.remove(clip.id);
          await readClips();
        },
      })),
    ].sort((a, b) => b.at - a.at);

  return (
    <PlaceScreen
      at="play"
      onGo={props.onGo}
      onTune={props.onTune}
      onInstrument={props.onInstrument}
    >
      <Show when={props.error}>
        <p class="error" role="alert">
          {props.error}
        </p>
      </Show>
      <ImproviseCard onStart={props.onImprovise} />
      <section class="tabs">
        <div class="row">
          <h2>{t().songs}</h2>
          <IconButton
            icon="plus"
            label={t().openSong}
            disabled={state() === "reading"}
            onClick={() => picker?.click()}
          />
        </div>
        <input
          ref={(element) => {
            picker = element;
          }}
          type="file"
          accept={FORMATS}
          hidden
          onChange={(event) => {
            void read(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }}
        />
        <Drawing />
        <small>{t().songFormats}</small>
        <Show when={state() === "reading"}>
          <p role="status">{t().readingSong}</p>
        </Show>
        <Show when={state() === "empty" || state() === "failed"}>
          <p class="error" role="alert">
            {state() === "empty" ? t().emptySong : t().songFailed}
          </p>
        </Show>
        <Show when={score()}>
          {(now) => (
            <>
              <h3>{t().whichPart}</h3>
              <div class="toggles">
                <For each={now().parts}>
                  {(part) => (
                    <button type="button" onClick={() => choose(part)}>
                      {part.name}
                    </button>
                  )}
                </For>
              </div>
            </>
          )}
        </Show>
      </section>
      <Show when={all().length > 0}>
        <ul class="kept" aria-label={t().kept}>
          <For each={all()}>
            {(each) => (
              <li>
                <button type="button" class="open" onClick={each.open}>
                  <Icon name={each.icon} />
                  <span>{each.name}</span> <small>{t().bars(each.bars)}</small>
                </button>
                <IconButton
                  icon={deleting() === each.id ? "check" : "trash"}
                  class={deleting() === each.id ? "primary" : ""}
                  label={
                    deleting() === each.id
                      ? `${t().deleteConfirm}: ${each.name}`
                      : `${t().deleteTake}: ${each.name}`
                  }
                  onClick={() => {
                    if (deleting() !== each.id) return setDeleting(each.id);
                    void each.remove();
                  }}
                />
              </li>
            )}
          </For>
        </ul>
      </Show>
    </PlaceScreen>
  );
}
