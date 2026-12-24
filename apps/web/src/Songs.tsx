import type { Part, ReadScore } from "@bassup/scores";
import { createResource, createSignal, For, Show } from "solid-js";
import { type Clip, clips } from "./clips.ts";
import { profileKnown } from "./progress.ts";
import { settings, t } from "./settings.ts";
import { type KeptSong, newSong, readFile, songs } from "./songs.ts";

const FORMATS = ".gp,.gp3,.gp4,.gp5,.gpx,.xml,.musicxml,.mxl,.txt,.tab";

const orNone = <T,>(read: Promise<T[]>) =>
  read.catch((error) => {
    console.warn(error);
    return [];
  });

/** The tablatures of the player: from a file, or improvised here. */
export function Songs(props: {
  onOpen: (song: KeptSong) => void;
  onOpenClip: (clip: Clip) => void;
  onBack: () => void;
}) {
  const profile = () => [settings.profileId] as const;
  const [kept, { refetch }] = createResource(profile, ([id]) => orNone(songs.of(id)));
  const [improvised] = createResource(profile, ([id]) => orNone(clips.of(id)));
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
      const basses = found.parts.filter(({ isBass }) => isBass);
      const [only] = basses.length > 0 ? basses : found.parts;
      if (only && (basses.length === 1 || found.parts.length === 1)) await add(found, only);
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
    props.onOpen(added);
  }
  const choose = (part: Part) => {
    const from = score();
    if (!from) return;
    add(from, part).catch((error) => {
      console.warn(error);
      setState("failed");
    });
  };

  return (
    <main class="setup">
      <h1>{t().songs}</h1>
      <p>{t().songsHint}</p>
      <button
        type="button"
        class="primary"
        disabled={state() === "reading"}
        onClick={() => picker?.click()}
      >
        {t().openSong}
      </button>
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
          <section class="today">
            <h2>{t().whichPart}</h2>
            <ul class="list">
              <For each={now().parts}>
                {(part) => (
                  <li>
                    <button type="button" onClick={() => choose(part)}>
                      {part.name}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </section>
        )}
      </Show>
      <Show when={kept()?.length}>
        <ul class="list">
          <For each={kept()}>
            {(each) => (
              <li class="choice">
                <button type="button" onClick={() => props.onOpen(each)}>
                  {each.name} <small>{t().bars(each.song.bars.length)}</small>
                </button>
                <button
                  type="button"
                  classList={{ error: deleting() === each.id }}
                  aria-label={`${t().deleteTake}: ${each.name}`}
                  onClick={() => {
                    if (deleting() !== each.id) return setDeleting(each.id);
                    void songs.remove(each.id).then(refetch);
                  }}
                >
                  {deleting() === each.id ? t().deleteTake : "✕"}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={improvised()?.length}>
        <section class="today">
          <h2>{t().savedTakes}</h2>
          <ul class="list">
            <For each={improvised()}>
              {(clip) => (
                <li>
                  <button type="button" onClick={() => props.onOpenClip(clip)}>
                    {clip.name} <small>{t().bars(clip.bars)}</small>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}
