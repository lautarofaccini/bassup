import {
  barsOf,
  changeEqual,
  changeNote,
  equalNotes,
  positionsOf,
  SLOTS_PER_BAR,
  stringNumber,
  type TabNote,
  type TabTechnique,
  tabLabel,
  tabText,
  writeFret,
} from "@bassup/core";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { type Clip, clips } from "./clips.ts";
import { createCues, type Sounding, soundOf } from "./cues.ts";
import { Check } from "./fields.tsx";
import { type FileToSave, timestamp } from "./files.ts";
import { type Film, filmExtension, readyToMove } from "./film.ts";
import { Icon } from "./icons.tsx";
import { SaveFiles } from "./SaveFiles.tsx";
import { Inner } from "./Shell.tsx";
import { instrument, settings, t, tuning } from "./settings.ts";
import { Tab, type TabPlace } from "./Tab.tsx";
import {
  barSeconds,
  barsFor,
  cutSound,
  readSound,
  type SeenTake,
  type Take,
  writeTab,
} from "./take.ts";

/** Sound kept before the first bar, in seconds: the first note may be early. */
const EARLY = 0.1;
const WAIT = 0.15;
/** The film may be this far from the sound, in seconds. */
const OUT_OF_STEP = 0.25;
/** By the key of each one. */
const TECHNIQUES: Readonly<Record<string, TabTechnique>> = {
  h: "hammer",
  p: "pull",
  s: "slide",
  b: "bend",
  v: "vibrato",
  t: "tap",
};
/** Sixteenths across, and strings up. */
const ARROWS: Readonly<Record<string, readonly [0 | 1 | -1, 0 | 1 | -1]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};

interface Sound {
  readonly samples: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
  readonly lead: number;
}

/** Listens to an improvisation, corrects its tablature and keeps a part of it. */
export function TakeScreen(props: {
  source: { take: Take } | { clip: Clip };
  onPractice: (clip: Clip) => void;
  onDone: () => void;
}) {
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
  const [name, setName] = createSignal(clip?.name ?? t().takeName(new Date(at)));
  const [withSound, setWithSound] = createSignal(clip ? clip.audio !== null : true);
  const [film, setFilm] = createSignal<Film | null>(null);
  const [withFilm, setWithFilm] = createSignal(clip ? Boolean(clip.film) : true);
  const [sight, setSight] = createSignal<SeenTake | null>(null);
  const [failed, setFailed] = createSignal(false);
  /** As it was kept the last time. */
  const [saved, setSaved] = createSignal(clip);
  const [files, setFiles] = createSignal<readonly FileToSave[] | null>(null);

  onMount(async () => {
    try {
      if ("clip" in source) {
        const { audio, lead, film, filmLead = 0 } = source.clip;
        setNotes(source.clip.notes);
        setBars(source.clip.bars);
        setTo(source.clip.bars);
        if (source.clip.notes[0]) goTo(source.clip.notes[0].slot, source.clip.notes[0].string);
        if (audio) setSound({ ...(await readSound(audio)), lead });
        if (film) setFilm({ blob: film, from: lead - filmLead });
      } else {
        const { take } = source;
        const { samples, sampleRate } = take;
        const { notes, delay, sight } = await writeTab(take);
        setSight(sight);
        setFilm(take.film);
        const heard = Math.floor((samples.length / sampleRate - take.lead - delay) / bar);
        const all = Math.max(barsFor(notes), heard, 1);
        const first = notes[0] ? Math.floor(notes[0].slot / SLOTS_PER_BAR) : 0;
        setSound({ samples, sampleRate, lead: take.lead + delay });
        setNotes(notes);
        setBars(all);
        setFrom(first);
        setTo(barsFor(notes));
        if (notes[0]) goTo(notes[0].slot, notes[0].string);
      }
      setState("ready");
    } catch (error) {
      console.error(error);
      setState("failed");
    }
  });

  /** Where the film is shown. */
  let video: HTMLVideoElement | undefined;
  const filmUrl = createMemo(() => {
    const blob = film()?.blob;
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    onCleanup(() => URL.revokeObjectURL(url));
    return url;
  });
  /** The film at a bar of the sound. It goes on by itself, and is only moved if it falls behind. */
  function show(place: number, isFirst = false) {
    const [filmed, recorded] = [film(), sound()];
    if (!video || !filmed || !recorded) return;
    const at = Math.max(0, recorded.lead + place * bar - filmed.from);
    if (isFirst || Math.abs(video.currentTime - at) > OUT_OF_STEP) video.currentTime = at;
  }

  /** Bar that sounds now, with its fraction. */
  const [now, setNow] = createSignal<number | null>(null);
  let stop = () => {};
  let frame = 0;
  function halt() {
    stop();
    cancelAnimationFrame(frame);
    cues.silence();
    video?.pause();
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
      show(first, true);
      video?.play().catch(console.warn);
    }
    const soundingOf = (note: TabNote): Sounding => ({
      at: note.slot * slot,
      length: note.length * slot,
      midi: (tuned.strings[note.string]?.midi ?? 0) + (note.fret ?? 0),
      ...soundOf(note),
    });
    if (what === "tab") {
      stop = cues.stream(barsOf(notes(), first, last).map(soundingOf), tuned.a4Hz, start);
    }
    const follow = () => {
      const place = first + (cues.now() - start) / bar;
      if (place >= last) return halt();
      setNow(Math.max(first, place));
      if (what === "sound" && place > first) show(place);
      frame = requestAnimationFrame(follow);
    };
    follow();
  }

  /** What is saved is no longer what is shown. */
  function touched() {
    setFiles(null);
    halt();
  }
  /** The notes before each change, the latest last. */
  const [past, setPast] = createSignal<readonly (readonly TabNote[])[]>([]);
  function write(next: readonly TabNote[]): boolean {
    if (next === notes()) return false;
    touched();
    setPast([...past(), notes()]);
    setNotes(next);
    return true;
  }
  function undo() {
    const before = past().at(-1);
    if (!before) return;
    touched();
    setPast(past().slice(0, -1));
    setNotes(before);
    setMoved(null);
  }

  /** Where the next fret is written. */
  const [cursor, setCursor] = createSignal({ slot: 0, string: 0 });
  const chosen = () =>
    notes().find(({ slot, string }) => slot === cursor().slot && string === cursor().string);
  /** The last note that went to another place, and the place where it was. */
  const [moved, setMoved] = createSignal<{ from: TabNote; to: TabNote } | null>(null);
  const others = () => {
    const last = moved();
    return last ? equalNotes(notes(), last.from).length : 0;
  };
  /** Where the fret is written. */
  let field: HTMLInputElement | undefined;
  const fretText = () => {
    const note = chosen();
    return note ? (note.fret === null ? "x" : String(note.fret)) : "";
  };
  function showFret() {
    if (!field) return;
    field.value = fretText();
    if (document.activeElement === field) field.select();
  }
  createEffect(on([cursor, state], showFret));
  // What is being written stays as it is.
  createEffect(() => field?.value !== fretText() && showFret());

  function goTo(slot: number, string: number) {
    setMoved(null);
    setCursor({
      slot: Math.min(bars() * SLOTS_PER_BAR - 1, Math.max(0, slot)),
      string: Math.min(tuned.strings.length - 1, Math.max(0, string)),
    });
  }
  /** The next note, on any string. */
  function goToNote(by: 1 | -1) {
    const { slot } = cursor();
    const next =
      by > 0 ? notes().find((note) => note.slot > slot) : notes().findLast((n) => n.slot < slot);
    if (next) goTo(next.slot, next.string);
  }
  function change(change: Partial<TabNote>) {
    const note = chosen();
    if (!note || !write(changeNote(notes(), note, change, bars()))) return;
    const to = { ...note, ...change };
    setCursor({ slot: to.slot, string: to.string });
    setMoved("string" in change ? { from: note, to } : null);
  }
  function setFret(fret: number | null, isMore = false) {
    const before = chosen();
    if (!write(writeFret(notes(), cursor(), fret, bars()))) return;
    const to = chosen();
    const from = isMore ? moved()?.from : before;
    setMoved(from && to && from.fret !== to.fret ? { from, to } : null);
  }
  function writeField() {
    if (!field) return;
    const digits = field.value.replace(/\D/g, "");
    // It may be about to be written again.
    if (!digits) return;
    const fits = Number(digits) <= instrument().frets;
    const fret = Number(fits ? digits : digits.slice(-1));
    field.value = String(fret);
    setFret(fret, fits && digits.length > 1);
  }
  function setHow(how: TabTechnique) {
    const note = chosen();
    if (note && note.fret !== null) change({ how: note.how === how ? undefined : how });
  }
  function remove() {
    const note = chosen();
    if (note) write(notes().filter((each) => each !== note));
    setMoved(null);
  }
  function changeOthers() {
    const last = moved();
    if (last) write(changeEqual(notes(), last.from, last.to));
    setMoved(null);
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
  const shiftNote = (by: 1 | -1) => change({ slot: cursor().slot + by });
  const lengthen = (by: 1 | -1) => change({ length: (chosen()?.length ?? 0) + by });

  /** What each key does. Returns false for those that are not of the tablature. */
  function press({ key, ctrlKey, metaKey, shiftKey }: KeyboardEvent): boolean {
    const isHeld = ctrlKey || metaKey;
    const { slot, string } = cursor();
    const arrow = ARROWS[key];
    if (arrow) {
      const [across, up] = arrow;
      if (isHeld) across ? shiftNote(across) : up && changeString(up);
      else if (shiftKey && across) goToNote(across);
      else goTo(slot + across, string + up);
      return true;
    }
    if (isHeld) {
      if (key.toLowerCase() !== "z") return false;
      undo();
      return true;
    }
    const how = TECHNIQUES[key.toLowerCase()];
    if (key.toLowerCase() === "x") setFret(null);
    else if (key === "Delete" || key === "Backspace") remove();
    else if (key === "+") lengthen(1);
    else if (key === "-") lengthen(-1);
    else if (how) setHow(how);
    else if (key === "Enter" && others() > 0) changeOthers();
    else if (key === " ") now() === null ? play(sound() ? "sound" : "tab") : halt();
    else return false;
    return true;
  }
  const onKey = (event: KeyboardEvent) => {
    const at = event.target as HTMLElement | null;
    if (state() !== "ready" || event.altKey) return;
    if (at !== field && at?.closest("input, select, dialog")) return;
    const isDigit = /^[0-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey;
    if (isDigit) {
      // The number goes to the field, from anywhere.
      if (at !== field) field?.focus();
      return;
    }
    const isPart = field && field.selectionStart !== 0 && field.value !== "";
    if (at === field && event.key === "Backspace" && isPart) return;
    // A button that has the focus answers to its own keys.
    if ((event.key === " " || event.key === "Enter") && at?.closest("button")) return;
    if (press(event)) event.preventDefault();
  };
  document.addEventListener("keydown", onKey);
  onCleanup(() => document.removeEventListener("keydown", onKey));

  const choose = ({ note, slot, string }: TabPlace) => {
    goTo(note?.slot ?? slot, string);
    // On a phone this opens the keyboard.
    if (!note) field?.focus();
  };
  /** Everything a sixteenth earlier or later. */
  function shift(by: 1 | -1) {
    const last = bars() * SLOTS_PER_BAR;
    const next = notes().map((note) => ({ ...note, slot: note.slot + by }));
    if (next.some(({ slot, length }) => slot < 0 || slot + length > last)) return;
    write(next);
    setCursor({ ...cursor(), slot: Math.max(0, cursor().slot + by) });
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
      const filmed = recorded && withFilm() ? film() : null;
      const kept: Clip = {
        id: clip?.id ?? crypto.randomUUID(),
        profileId: settings.profileId,
        at,
        instrument: settings.instrument,
        name: name().trim() || t().takeName(new Date(at)),
        bpm,
        bars: to() - from(),
        notes: barsOf(notes(), from(), to()),
        tuning: { ...tuned, strings: tuned.strings.map((each) => ({ ...each })) },
        audio,
        lead: recorded ? recorded.lead + from() * bar - start : 0,
        film: filmed?.blob ?? null,
        filmLead: filmed && recorded ? recorded.lead + from() * bar - filmed.from : 0,
      };
      await clips.save(kept);
      setSaved(kept);
      const title = `bassup-${timestamp(new Date(at))}`;
      const names = tuned.strings.map(({ letter, accidental }) => letter + accidental);
      const saw = sight();
      const camera = saw ? `\n${t().cameraSaw(saw.seen, saw.all)}\n` : "";
      const text = `${kept.name} · ${bpm} BPM\n\n${tabText(kept.notes, names)}\n${camera}`;
      setFiles([
        { name: `${title}.txt`, blob: new Blob([text], { type: "text/plain" }) },
        ...(audio ? [{ name: `${title}.wav`, blob: audio }] : []),
        ...(filmed ? [{ name: `${title}.${filmExtension(filmed.blob)}`, blob: filmed.blob }] : []),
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
  /** Each one tells its key. */
  const tool = (label: string, sign: JSX.Element, key: string, action: () => void) => (
    <button type="button" aria-label={label} title={`${label} (${key})`} onClick={action}>
      {sign}
    </button>
  );
  const editor = () => (
    <section class="editor" aria-label={t().correct}>
      <div class="tools">
        <label>
          {t().fretLabel}
          <input
            ref={field}
            type="text"
            inputmode="numeric"
            autocomplete="off"
            onFocus={() => field?.select()}
            onInput={writeField}
            onBlur={showFret}
          />
        </label>
        {tool(t().mutedHit, "x", "X", () => setFret(null))}
        <For each={Object.entries(TECHNIQUES)}>
          {([key, how]) => (
            <button
              type="button"
              aria-pressed={chosen()?.how === how}
              title={`${t().tabTechniques[how]} (${key.toUpperCase()})`}
              onClick={() => setHow(how)}
            >
              {t().tabTechniques[how]}
            </button>
          )}
        </For>
        <span>{t().duration}</span>
        {tool(t().shorter, "−", "−", () => lengthen(-1))}
        {tool(t().longer, "+", "+", () => lengthen(1))}
        <span>{t().moveNote}</span>
        {tool(t().earlier, "←", "Ctrl ←", () => shiftNote(-1))}
        {tool(t().later, "→", "Ctrl →", () => shiftNote(1))}
        {tool(t().lowerString, "↓", "Ctrl ↓", () => changeString(-1))}
        {tool(t().higherString, "↑", "Ctrl ↑", () => changeString(1))}
        {tool(t().deleteNote, <Icon name="trash" />, t().deleteKey, remove)}
        <button type="button" disabled={past().length === 0} title="Ctrl Z" onClick={undo}>
          {t().undo}
        </button>
        <Show when={others() > 0}>
          <button type="button" class="primary" title="Enter" onClick={changeOthers}>
            {t().changeOthers(others())}
          </button>
        </Show>
      </div>
      <p class="keys">{t().editKeys}</p>
      <p class="hidden-text" role="status">
        {t().cursorAt(
          Math.floor(cursor().slot / SLOTS_PER_BAR) + 1,
          (cursor().slot % SLOTS_PER_BAR) + 1,
          t().stringLabel(stringNumber(tuned, cursor().string)),
          chosen() ? tabLabel(chosen() as TabNote) : t().empty,
        )}
      </p>
    </section>
  );

  return (
    <Inner class="take" title={clip ? clip.name : t().yourTake} onBack={props.onDone}>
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
                <Icon name="stop" />
                {t().stopPlaying}
              </button>
            }
          >
            <Show when={sound()}>
              <button type="button" class="primary" onClick={() => play("sound")}>
                <Icon name="start" />
                {t().playTake}
              </button>
            </Show>
            <button type="button" onClick={() => play("tab")}>
              <Icon name="tab" />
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
        <div class="work">
          {editor()}
          <Show when={filmUrl() || sight()}>
            <figure class="film">
              <Show when={filmUrl()}>
                {(url) => (
                  <video
                    ref={(element) => {
                      video = element;
                      readyToMove(element)
                        .then(() => show(from(), true))
                        .catch(console.warn);
                    }}
                    src={url()}
                    aria-label={t().camera}
                    muted
                    playsinline
                  />
                )}
              </Show>
              <Show when={sight()}>
                {(saw) => <figcaption>{t().cameraSaw(saw().seen, saw().all)}</figcaption>}
              </Show>
            </figure>
          </Show>
        </div>
        <Tab
          notes={notes()}
          bars={bars()}
          tuning={tuned}
          from={from()}
          to={to()}
          now={now()}
          cursor={cursor()}
          onChoose={choose}
        />
        <div class="keep">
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
          <Show when={withSound() && film()}>
            {(filmed) => (
              <Check
                label={t().keepFilm(Math.max(1, Math.round(filmed().blob.size / 1e6)))}
                checked={withFilm()}
                onChange={(on) => {
                  setFiles(null);
                  setWithFilm(on);
                }}
              />
            )}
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
                <Show when={saved()}>
                  {(kept) => (
                    <button type="button" onClick={() => props.onPractice(kept())}>
                      {t().practiseTake}
                    </button>
                  )}
                </Show>
                <SaveFiles files={ready} />
              </div>
            )}
          </Show>
          <Show when={!clip && !files()}>
            <button type="button" onClick={() => props.onDone()}>
              <Icon name="trash" />
              {t().discardTake}
            </button>
          </Show>
        </div>
        <Show when={failed()}>
          <p class="error" role="alert">
            {t().saveFailed}
          </p>
        </Show>
      </Show>
    </Inner>
  );
}
