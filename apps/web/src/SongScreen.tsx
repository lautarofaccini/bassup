import {
  type ChosenFingers,
  type Finger,
  fingerKeys,
  fitSong,
  learnFromSong,
  type PlacedNote,
  type PluckFinger,
  songPlace,
  songTime,
} from "@bassup/core";
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import { createCues, type Sounding, soundOf } from "./cues.ts";
import { fingerOptions, pluckSign, songFingers, usesPick } from "./fingering.ts";
import { Icon, Segments } from "./icons.tsx";
import { Inner } from "./Shell.tsx";
import { SongTab } from "./SongTab.tsx";
import { instrument, setSettings, settings, t, tuning } from "./settings.ts";
import {
  FULL_SPEED,
  type KeptSong,
  SLOWEST_SPEED,
  type SongFingers,
  type SongPlace,
} from "./songs.ts";
import { TempoChoice } from "./TempoChoice.tsx";

const WAIT = 0.15;
const STEP = 5;
const LEFT: readonly Finger[] = [1, 2, 3, 4];
const RIGHT: readonly PluckFinger[] = [1, 2];
const numbered = (finger: Finger) => [finger, String(finger)] as const;

/** Chooses what part of a tablature to practise, and how fast. */
export function SongScreen(props: {
  song: KeptSong;
  onStart: (place: SongPlace) => void;
  /** Something changed that is worth keeping. */
  onKeep: (place: SongPlace) => void;
  onBack: () => void;
}) {
  const { song } = props.song;
  const tuned = tuning();
  const fitted = fitSong(song, instrument(), tuned);
  const [from, setFrom] = createSignal(props.song.from);
  const [to, setTo] = createSignal(props.song.to);
  const [speed, setSpeed] = createSignal(props.song.speed);
  const [now, setNow] = createSignal<number | null>(null);
  const [corrected, setCorrected] = createSignal<SongFingers>(props.song.fingers ?? {});
  const [chosen, setChosen] = createSignal<PlacedNote | null>(null);
  const keys = fingerKeys(fitted);
  const fingers = createMemo(() => songFingers(fitted, corrected()));
  const isHere = (note: PlacedNote) => (keys.get(note)?.here ?? "") in corrected();
  const own = (note: PlacedNote) => {
    const { here = "", alike = "" } = keys.get(note) ?? {};
    return corrected()[here] ?? corrected()[alike];
  };
  /** Whether the finger goes only in this bar, or in every one like it. */
  const [onlyHere, setOnlyHere] = createSignal(false);
  const place = (): SongPlace => ({ from: from(), to: to(), speed: speed(), fingers: corrected() });
  function choose(note: PlacedNote) {
    setOnlyHere(isHere(note));
    setChosen((now) => (now === note ? null : note));
  }
  /** The notes around adapt to it, and the next passages learn from it. */
  function correct(note: PlacedNote, fingers: ChosenFingers) {
    const { here = "", alike = "" } = keys.get(note) ?? {};
    const { right } = fingers;
    if (settings.instrument === "bass" && right && right !== own(note)?.right) {
      const kept = new Map(
        fitted.notes.flatMap((each) => {
          const chosen = own(each);
          return chosen ? [[each, chosen] as const] : [];
        }),
      );
      setSettings("habits", learnFromSong(fitted, fingerOptions(), kept, note, right));
    }
    const { [here]: _, ...others } = corrected();
    const isEmpty = !fingers.left && !fingers.right;
    if (onlyHere()) setCorrected({ ...others, [here]: fingers });
    else {
      const { [alike]: __, ...rest } = others;
      setCorrected(isEmpty ? rest : { ...rest, [alike]: fingers });
    }
    props.onKeep(place());
  }
  const cues = createCues();
  onCleanup(cues.close);
  let stop = () => {};
  function halt() {
    stop();
    stop = () => {};
    setNow(null);
  }
  onCleanup(halt);

  function listen() {
    halt();
    const time = songTime(song.bars, from(), speed() / FULL_SPEED);
    const start = song.bars[from()]?.at ?? 0;
    const last = song.bars[to() - 1];
    const end = last ? last.at + last.beats : start;
    const notes = fitted.notes
      .filter(({ at }) => at >= start - 0.001 && at < end - 0.001)
      .map((note): Sounding => {
        const at = time(note.at);
        return {
          at,
          length: Math.max(0.05, time(Math.min(end, note.at + note.length)) - at),
          midi: note.midi ?? tuned.strings[note.string]?.midi ?? 0,
          ...soundOf(note),
        };
      });
    const begin = cues.now() + WAIT;
    const silence = cues.stream(notes, tuned.a4Hz, begin);
    const place = songPlace(song.bars, from(), speed() / FULL_SPEED);
    let frame = 0;
    const follow = () => {
      const at = place(cues.now() - begin);
      if (at >= end - 0.001) return halt();
      setNow(at);
      frame = requestAnimationFrame(follow);
    };
    stop = () => {
      cancelAnimationFrame(frame);
      silence();
    };
    follow();
  }

  const change = (set: () => void) => {
    halt();
    set();
  };
  const barOptions = (first: number, last: number) =>
    Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
  const bpm = () => Math.round(((song.bars[from()]?.bpm ?? 0) * speed()) / FULL_SPEED);
  const faster = (by: number) =>
    change(() => setSpeed((speed) => Math.min(FULL_SPEED, Math.max(SLOWEST_SPEED, speed + by))));
  return (
    <Inner class="take" title={props.song.name} onBack={props.onBack}>
      <Show when={fitted.lost > 0}>
        <p class="error">{t().lostNotes(fitted.lost)}</p>
      </Show>
      <div class="player">
        <label>
          {t().fromBar}
          <select
            value={from()}
            onChange={(event) => {
              const value = Number(event.currentTarget.value);
              change(() => {
                // The section keeps its length when it can.
                const next = Math.min(song.bars.length, value + to() - from());
                setFrom(value);
                setTo(next);
              });
            }}
          >
            <For each={barOptions(0, song.bars.length - 1)}>
              {(each) => <option value={each}>{each + 1}</option>}
            </For>
          </select>
        </label>
        <label>
          {t().toBar}
          <select
            value={to()}
            onChange={(event) => {
              const value = Number(event.currentTarget.value);
              change(() => setTo(value));
            }}
          >
            <For each={barOptions(from() + 1, song.bars.length)}>
              {(each) => <option value={each}>{each}</option>}
            </For>
          </select>
        </label>
        <button
          type="button"
          onClick={() =>
            change(() => {
              setFrom(0);
              setTo(song.bars.length);
            })
          }
        >
          {t().wholeSong}
        </button>
        <TempoChoice
          text={
            <>
              {speed()} % <small>{bpm()} BPM</small>
            </>
          }
          by={STEP}
          onChange={faster}
        />
      </div>
      <div class="player">
        <button type="button" class="primary" onClick={() => props.onStart(place())}>
          <Icon name="start" />
          {t().practiseBars(to() - from())}
        </button>
        <button type="button" onClick={() => (now() === null ? listen() : halt())}>
          <Icon name={now() === null ? "sound" : "stop"} />
          {now() === null ? t().playTab : t().stopPlaying}
        </button>
      </div>
      <Show when={chosen()} keyed fallback={<p class="editor">{t().chooseFinger}</p>}>
        {(note) => (
          <section class="editor">
            <Segments
              label={t().leftHand}
              shown
              value={own(note)?.left ?? null}
              options={[[null, t().autoFinger] as const, ...LEFT.map(numbered)]}
              onChange={(left) => correct(note, { ...own(note), left: left ?? undefined })}
            />
            <Show when={settings.instrument === "bass" || usesPick()}>
              <Segments
                label={t().rightHand}
                shown
                value={own(note)?.right ?? null}
                options={[
                  [null, t().autoFinger] as const,
                  ...RIGHT.map((each) => [each, pluckSign(each)] as const),
                ]}
                onChange={(right) => correct(note, { ...own(note), right: right ?? undefined })}
              />
            </Show>
            <Segments
              label={t().whereFinger}
              shown
              value={onlyHere() ? "here" : "alike"}
              options={[
                ["alike", t().inEqualBars],
                ["here", t().onlyHere],
              ]}
              onChange={(where) => {
                const fingers = own(note) ?? {};
                setOnlyHere(where === "here");
                correct(note, fingers);
              }}
            />
          </section>
        )}
      </Show>
      <SongTab
        bars={song.bars}
        notes={fitted.notes}
        strings={tuned.strings.length}
        first={0}
        last={song.bars.length}
        from={from()}
        to={to()}
        now={now()}
        fingers={fingers()}
        chosen={chosen()}
        onChoose={choose}
      />
    </Inner>
  );
}
