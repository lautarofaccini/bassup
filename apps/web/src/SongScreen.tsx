import { fitSong, songPlace, songTime } from "@bassup/core";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { createCues, type Sounding, soundOf } from "./cues.ts";
import { SongTab } from "./SongTab.tsx";
import { instrument, t, tuning } from "./settings.ts";
import { FULL_SPEED, type KeptSong, SLOWEST_SPEED, type SongPlace } from "./songs.ts";

const WAIT = 0.15;
const STEP = 5;

/** Chooses what part of a tablature to practise, and how fast. */
export function SongScreen(props: {
  song: KeptSong;
  onStart: (place: SongPlace) => void;
  onBack: () => void;
}) {
  const { song } = props.song;
  const tuned = tuning();
  const fitted = fitSong(song, instrument(), tuned);
  const [from, setFrom] = createSignal(props.song.from);
  const [to, setTo] = createSignal(props.song.to);
  const [speed, setSpeed] = createSignal(props.song.speed);
  const [now, setNow] = createSignal<number | null>(null);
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
    <main class="setup take">
      <h1>{props.song.name}</h1>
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
        <div class="bpm">
          <button type="button" aria-label={t().slower} onClick={() => faster(-STEP)}>
            −
          </button>
          <strong>
            {speed()} % <small>{bpm()} BPM</small>
          </strong>
          <button type="button" aria-label={t().faster} onClick={() => faster(STEP)}>
            +
          </button>
        </div>
      </div>
      <div class="player">
        <button
          type="button"
          class="primary"
          onClick={() => props.onStart({ from: from(), to: to(), speed: speed() })}
        >
          {t().practiseBars(to() - from())}
        </button>
        <button type="button" onClick={() => (now() === null ? listen() : halt())}>
          {now() === null ? t().playTab : t().stopPlaying}
        </button>
      </div>
      <SongTab
        bars={song.bars}
        notes={fitted.notes}
        strings={tuned.strings.length}
        first={0}
        last={song.bars.length}
        from={from()}
        to={to()}
        now={now()}
      />
      <button type="button" onClick={() => props.onBack()}>
        {t().back}
      </button>
    </main>
  );
}
