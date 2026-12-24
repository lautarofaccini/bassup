import {
  barsOf,
  changeNote,
  positionsOf,
  SLOTS_PER_BAR,
  type TabNote,
  type TabTechnique,
  tabText,
} from "@bassup/core";
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { type Clip, saveClip } from "./clips.ts";
import { createCues, type Sounding } from "./cues.ts";
import { type FileToSave, timestamp } from "./files.ts";
import { SaveFiles } from "./SaveFiles.tsx";
import { Check } from "./Setup.tsx";
import { instrument, settings, t, tuning } from "./settings.ts";
import { Tab, type TabPlace } from "./Tab.tsx";
import { barSeconds, barsFor, cutSound, readSound, type Take, writeTab } from "./take.ts";

/** Sound kept before the first bar, in seconds: the first note may be early. */
const EARLY = 0.1;
const WAIT = 0.15;
const AHEAD = 1.5;
const EVERY_MS = 200;
const TECHNIQUES: readonly TabTechnique[] = ["hammer", "pull", "slide", "bend", "vibrato", "tap"];
const TOUCHES = { hammer: "legato", pull: "legato", tap: "legato" } as const;

interface Sound {
  readonly samples: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
  readonly lead: number;
}

/** Listens to an improvisation, corrects its tablature and keeps a part of it. */
export function TakeScreen(props: { source: { take: Take } | { clip: Clip }; onDone: () => void }) {
  const { source } = props;
  const clip = "clip" in source ? source.clip : null;
  const bpm = "clip" in source ? source.clip.bpm : source.take.bpm;
  const tuned = clip?.tuning ?? tuning();
  const at = clip?.at ?? Date.now();
  const bar = barSeconds(bpm);
  const slot = bar / SLOTS_PER_BAR;
  const cues = createCues();
  onCleanup(cues.close);

  const [state, setState] = createSignal<"writing" | "ready" | "failed">("writing");
  const [sound, setSound] = createSignal<Sound | null>(null);
  const [notes, setNotes] = createSignal<readonly TabNote[]>([]);
  const [bars, setBars] = createSignal(1);
  const [from, setFrom] = createSignal(0);
  const [to, setTo] = createSignal(1);
  const [chosen, setChosen] = createSignal<TabNote | null>(null);
  const [name, setName] = createSignal(clip?.name ?? t().takeName(new Date(at)));
  const [withSound, setWithSound] = createSignal(clip ? clip.audio !== null : true);
  const [failed, setFailed] = createSignal(false);
  const [files, setFiles] = createSignal<readonly FileToSave[] | null>(null);

  onMount(async () => {
    try {
      if ("clip" in source) {
        const { audio, lead } = source.clip;
        setNotes(source.clip.notes);
        setBars(source.clip.bars);
        setTo(source.clip.bars);
        if (audio) setSound({ ...(await readSound(audio)), lead });
      } else {
        const { take } = source;
        const { samples, sampleRate } = take;
        const { notes, delay } = await writeTab(take);
        const heard = Math.floor((samples.length / sampleRate - take.lead - delay) / bar);
        const all = Math.max(barsFor(notes), heard, 1);
        const first = notes[0] ? Math.floor(notes[0].slot / SLOTS_PER_BAR) : 0;
        setSound({ samples, sampleRate, lead: take.lead + delay });
        setNotes(notes);
        setBars(all);
        setFrom(first);
        setTo(barsFor(notes));
      }
      setState("ready");
    } catch (error) {
      console.error(error);
      setState("failed");
    }
  });

  /** Bar that sounds now, with its fraction. */
  const [now, setNow] = createSignal<number | null>(null);
  let timer: ReturnType<typeof setInterval> | undefined;
  let frame = 0;
  function halt() {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    cues.silence();
    setNow(null);
  }
  onCleanup(halt);

  function play(what: "sound" | "tab") {
    halt();
    const [first, last] = [from(), to()];
    const start = cues.now() + WAIT;
    const recorded = sound();
    if (what === "sound" && recorded) {
      const { samples, sampleRate, lead } = recorded;
      const place = (index: number) => Math.max(0, Math.round((lead + index * bar) * sampleRate));
      cues.sample(samples.slice(place(first), place(last)), sampleRate, WAIT);
    }
    const written = what === "tab" ? barsOf(notes(), first, last) : [];
    let ready = 0;
    // Little by little: every note is a sound to prepare.
    const prepare = () => {
      const near: Sounding[] = [];
      const passed = cues.now() - start;
      for (let note = written[ready]; note && note.slot * slot < passed + AHEAD; ) {
        near.push(soundingOf(note));
        note = written[++ready];
      }
      if (near.length > 0) cues.strum(near, tuned.a4Hz, start - cues.now());
    };
    const soundingOf = (note: TabNote): Sounding => ({
      at: note.slot * slot,
      length: note.length * slot,
      midi: (tuned.strings[note.string]?.midi ?? 0) + (note.fret ?? 0),
      bends: note.how === "bend",
      touch: note.fret === null ? "muted" : (TOUCHES[note.how as "hammer"] ?? "pluck"),
    });
    timer = setInterval(prepare, EVERY_MS);
    prepare();
    const follow = () => {
      const place = first + (cues.now() - start) / bar;
      if (place >= last) return halt();
      setNow(Math.max(first, place));
      frame = requestAnimationFrame(follow);
    };
    follow();
  }

  /** What is saved is no longer what is shown. */
  function touched() {
    setFiles(null);
    halt();
  }
  function change(change: Partial<TabNote>) {
    const note = chosen();
    if (!note) return;
    const next = changeNote(notes(), note, change, bars());
    if (next === notes()) return;
    touched();
    setChosen(next.find((each) => !notes().includes(each)) ?? null);
    setNotes(next);
  }
  function choose({ note, slot, string }: TabPlace) {
    if (note || chosen()) return setChosen(note === chosen() ? null : note);
    touched();
    const added: TabNote = { slot, length: 1, string, fret: 0 };
    setNotes(changeNote(notes(), added, {}, bars()));
    setChosen(notes().find((each) => each.slot === slot && each.string === string) ?? null);
  }
  function remove() {
    touched();
    setNotes(notes().filter((each) => each !== chosen()));
    setChosen(null);
  }
  /** The same note on the next string where it exists. */
  function changeString(by: 1 | -1) {
    const note = chosen();
    if (!note) return;
    if (note.fret === null) {
      if (tuned.strings[note.string + by]) change({ string: note.string + by });
      return;
    }
    const midi = (tuned.strings[note.string]?.midi ?? 0) + note.fret;
    const place = positionsOf(instrument(), tuned, midi).find(
      ({ string }) => string === note.string + by,
    );
    if (place) change({ ...place });
  }
  /** Everything a sixteenth earlier or later. */
  function shift(by: 1 | -1) {
    const last = bars() * SLOTS_PER_BAR;
    const moved = notes().map((note) => ({ ...note, slot: note.slot + by }));
    if (moved.some(({ slot, length }) => slot < 0 || slot + length > last)) return;
    touched();
    setChosen(null);
    setNotes(moved);
    setSound((now) => now && { ...now, lead: now.lead - by * slot });
  }

  async function save() {
    halt();
    setFailed(false);
    try {
      const recorded = withSound() ? sound() : null;
      const start = recorded ? Math.max(0, recorded.lead + from() * bar - EARLY) : 0;
      const audio =
        recorded && (await cutSound(recorded, start, recorded.lead + to() * bar + EARLY));
      const kept: Clip = {
        id: clip?.id ?? crypto.randomUUID(),
        profileId: settings.profileId,
        at,
        name: name().trim() || t().takeName(new Date(at)),
        bpm,
        bars: to() - from(),
        notes: barsOf(notes(), from(), to()),
        tuning: { ...tuned, strings: tuned.strings.map((each) => ({ ...each })) },
        audio,
        lead: recorded ? recorded.lead + from() * bar - start : 0,
      };
      await saveClip(kept);
      const title = `bassup-${timestamp(new Date(at))}`;
      const names = tuned.strings.map(({ letter, accidental }) => letter + accidental);
      const text = `${kept.name} · ${bpm} BPM\n\n${tabText(kept.notes, names)}\n`;
      setFiles([
        { name: `${title}.txt`, blob: new Blob([text], { type: "text/plain" }) },
        ...(audio ? [{ name: `${title}.wav`, blob: audio }] : []),
      ]);
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
  }

  const barOptions = (first: number, last: number) =>
    Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
  const move = (label: string, sign: string, action: () => void) => (
    <button type="button" aria-label={label} onClick={action}>
      {sign}
    </button>
  );
  const editor = (note: TabNote) => (
    <section class="editor">
      <div>
        <span>{t().fretLabel}</span>
        {move(t().lowerFret, "−", () => change({ fret: (note.fret ?? 0) - 1 }))}
        {move(t().higherFret, "+", () => {
          if ((note.fret ?? -1) < instrument().frets) change({ fret: (note.fret ?? -1) + 1 });
        })}
      </div>
      <div>
        <span>{t().whichString}</span>
        {move(t().lowerString, "↓", () => changeString(-1))}
        {move(t().higherString, "↑", () => changeString(1))}
      </div>
      <div>
        <span>{t().moment}</span>
        {move(t().earlier, "←", () => change({ slot: note.slot - 1 }))}
        {move(t().later, "→", () => change({ slot: note.slot + 1 }))}
      </div>
      <div>
        <span>{t().duration}</span>
        {move(t().shorter, "−", () => change({ length: note.length - 1 }))}
        {move(t().longer, "+", () => change({ length: note.length + 1 }))}
      </div>
      <select
        aria-label={t().technique}
        value={note.fret === null ? "muted" : (note.how ?? "")}
        onChange={(event) => {
          const how = event.currentTarget.value;
          if (how === "muted") change({ fret: null, how: undefined });
          else
            change({ fret: note.fret ?? 0, how: (how || undefined) as TabTechnique | undefined });
        }}
      >
        <option value="">{t().plucked}</option>
        <option value="muted">{t().mutedHit}</option>
        <For each={TECHNIQUES}>
          {(how) => <option value={how}>{t().tabTechniques[how]}</option>}
        </For>
      </select>
      <button type="button" onClick={remove}>
        {t().deleteNote}
      </button>
    </section>
  );

  return (
    <main class="setup take">
      <h1>{clip ? clip.name : t().yourTake}</h1>
      <Show when={state() === "writing"}>
        <p role="status">{t().writingTab}</p>
      </Show>
      <Show when={state() === "failed"}>
        <p class="error" role="alert">
          {t().takeFailed}
        </p>
      </Show>
      <Show when={state() === "ready"}>
        <div class="player">
          <Show
            when={now() === null}
            fallback={
              <button type="button" class="primary" onClick={halt}>
                {t().stopPlaying}
              </button>
            }
          >
            <Show when={sound()}>
              <button type="button" class="primary" onClick={() => play("sound")}>
                {t().playTake}
              </button>
            </Show>
            <button type="button" onClick={() => play("tab")}>
              {t().playTab}
            </button>
          </Show>
          <label>
            {t().fromBar}
            <select
              value={from()}
              onChange={(event) => {
                touched();
                setFrom(Number(event.currentTarget.value));
              }}
            >
              <For each={barOptions(0, to() - 1)}>
                {(each) => <option value={each}>{each + 1}</option>}
              </For>
            </select>
          </label>
          <label>
            {t().toBar}
            <select
              value={to()}
              onChange={(event) => {
                touched();
                setTo(Number(event.currentTarget.value));
              }}
            >
              <For each={barOptions(from() + 1, bars())}>
                {(each) => <option value={each}>{each}</option>}
              </For>
            </select>
          </label>
          <div class="shift">
            <span>{t().shiftAll}</span>
            {move(t().allEarlier, "←", () => shift(-1))}
            {move(t().allLater, "→", () => shift(1))}
          </div>
        </div>
        <Show when={chosen()} keyed fallback={<p class="editor">{t().editHint}</p>}>
          {editor}
        </Show>
        <Tab
          notes={notes()}
          bars={bars()}
          tuning={tuned}
          from={from()}
          to={to()}
          now={now()}
          chosen={chosen()}
          onChoose={choose}
        />
        <label>
          {t().nameLabel}
          <input
            type="text"
            maxLength={60}
            value={name()}
            onInput={(event) => {
              setFiles(null);
              setName(event.currentTarget.value);
            }}
          />
        </label>
        <Show when={sound()}>
          <Check
            label={t().keepSound}
            checked={withSound()}
            onChange={(on) => {
              setFiles(null);
              setWithSound(on);
            }}
          />
        </Show>
        <Show
          when={files()}
          fallback={
            <button type="button" class="primary" onClick={() => void save()}>
              {t().saveBars(to() - from())}
            </button>
          }
        >
          {(ready) => (
            <div class="actions">
              <p role="status">{t().takeSaved}</p>
              <SaveFiles files={ready} />
            </div>
          )}
        </Show>
        <Show when={failed()}>
          <p class="error" role="alert">
            {t().saveFailed}
          </p>
        </Show>
      </Show>
      <button type="button" onClick={() => props.onDone()}>
        {clip || files() ? t().back : t().discardTake}
      </button>
    </main>
  );
}
