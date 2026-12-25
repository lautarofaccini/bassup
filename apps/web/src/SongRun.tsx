import { type HeardNote, soundWasLost } from "@bassup/audio";
import {
  type AskedMoment,
  askSong,
  CLEAN_RUNS,
  fitSong,
  GESTURE_SLOWEST,
  hzToMidi,
  judgeSong,
  nextTempo,
  type PlacedNote,
  type PlayedPluck,
  pitchClassOf,
  type SongMark,
  type SongResult,
  songPlace,
  songTime,
} from "@bassup/core";
import { createSignal, onCleanup } from "solid-js";
import { createCues } from "./cues.ts";
import { Panel, type PanelState, Stage, Steps } from "./Exercise.tsx";
import { songFingers } from "./fingering.ts";
import { HandsFree } from "./HandsFree.tsx";
import { IconButton } from "./icons.tsx";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { listenOrders } from "./orders.ts";
import { SongTab } from "./SongTab.tsx";
import { FINGER_STAYS, otherFinger, seenAt } from "./seen.ts";
import { instrument, settings, t, tuning } from "./settings.ts";
import { FULL_SPEED, type KeptSong, SLOWEST_SPEED, type SongPlace } from "./songs.ts";
import { TempoChoice } from "./TempoChoice.tsx";

/** Seconds to get the hands ready before the count. */
const LEAD = 0.4;
/** After the last beat, for the latest note to arrive. */
const LAST_NOTE = 0.6;
/** Time to read the result, in milliseconds. */
const RESULT = 3500;
/** Passes without a sound before it waits for the player. */
const SILENT_RUNS = 2;
/** Level reports in a row, 43 ms each, that tell that the string stopped. */
const STILL_REPORTS = 2;
const REPORT = 0.043;
const STEP = 5;

type Phase = "ready" | "count" | "run" | "result" | "paused";
const TROUBLES = ["wrong", "missed", "early", "late", "short", "long"] as const;

/** Repeats a section of a tablature until it goes well, and then speeds it up. */
export function SongRun(props: {
  song: KeptSong;
  listening: Listening;
  onFinish: (place: SongPlace) => void;
}) {
  const { song, name } = props.song;
  const { listening } = props;
  const { input } = listening;
  const tuned = tuning();
  const fitted = fitSong(song, instrument(), tuned);
  const fingers = songFingers(fitted, props.song.fingers);
  const cues = createCues();
  onCleanup(cues.close);
  const orderOf = listenOrders(tuned);

  const [section, setSection] = createSignal({ from: props.song.from, to: props.song.to });
  const [level, setLevel] = createSignal({ bpm: props.song.speed, streak: 0 });
  const [phase, setPhase] = createSignal<Phase>("ready");
  const [beat, setBeat] = createSignal(0);
  const [now, setNow] = createSignal<number | null>(null);
  const [result, setResult] = createSignal<SongResult | null>(null);
  /** Notes that the camera saw on another string, and with another finger. */
  const [seen, setSeen] = createSignal({ strings: 0, fingers: 0 });
  const [marks, setMarks] = createSignal<ReadonlyMap<PlacedNote, SongMark>>(new Map());
  let asked: readonly AskedMoment[] = [];
  let played: { attack: number; midi: number; end: number }[] = [];
  let silent = 0;
  let calm = 0;
  /** Notes from before this do not resume a pause. */
  let deafUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let stopWaiting = () => {};

  function halt() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    stopWaiting();
    cues.silence();
  }
  onCleanup(halt);

  function prepare() {
    halt();
    setNow(null);
    setPhase("ready");
    stopWaiting = whenStill(listening, count);
  }

  function count() {
    const { from, to } = section();
    const speed = level().bpm / FULL_SPEED;
    const { moments, notes, seconds } = askSong(fitted, from, to, speed);
    const [bar] = song.bars.slice(from);
    if (!bar) return;
    asked = moments;
    const spacing = 60 / (bar.bpm * speed);
    const beats = Math.max(2, Math.round(bar.beats));
    const start = input.now() + LEAD;
    const first = start + beats * spacing;
    const before = input.report();
    played = [];
    for (let i = 0; i < beats; i++) cues.click(LEAD + i * spacing, i === 0 ? "accent" : "count");
    if (settings.metronome) {
      const time = songTime(song.bars, from, speed);
      for (const { at, beats: inside } of song.bars.slice(from, to)) {
        for (let i = 0; i < inside; i++) cues.click(first - start + LEAD + time(at + i), "beat");
      }
    }
    const place = songPlace(song.bars, from, speed);
    setBeat(0);
    setPhase("count");
    const follow = () => {
      const passed = input.now() - first;
      if (passed < 0) setBeat(Math.max(0, beats + Math.floor(passed / spacing)));
      else {
        if (phase() === "count") {
          setPhase("run");
          setResult(null);
          setMarks(new Map());
        }
        setNow(place(Math.min(passed, seconds - 0.001)));
      }
      if (passed < seconds + LAST_NOTE) frame = requestAnimationFrame(follow);
      else if (soundWasLost(before, input.report())) prepare();
      else judge(first, notes);
    };
    follow();
  }

  function judge(first: number, notes: readonly PlacedNote[][]) {
    const heard = played.map(
      ({ attack, midi, end }): PlayedPluck => ({
        attack: attack - first,
        midi,
        end: Math.min(end, input.now()) - first,
      }),
    );
    const run = judgeSong(asked, heard);
    if (run.asked > 0 && heard.every(({ attack }) => attack < 0)) {
      silent++;
      return silent >= SILENT_RUNS ? pause() : prepare();
    }
    silent = 0;
    setNow(null);
    setResult(run);
    setSeen(look(first, notes, run));
    setMarks(
      new Map(notes.flatMap((group, i) => group.map((note) => [note, run.marks[i] ?? "free"]))),
    );
    setLevel((level) => {
      const next = nextTempo(level, run.clean);
      return { ...next, bpm: Math.min(FULL_SPEED, next.bpm) };
    });
    setPhase("result");
    if (settings.sounds) deafUntil = input.now() + cues.play(run.clean ? "right" : "wrong");
    timer = setTimeout(prepare, RESULT);
  }

  /** What the camera has to say about the notes that went well. */
  function look(first: number, notes: readonly PlacedNote[][], run: SongResult) {
    const found = { strings: 0, fingers: 0 };
    for (const [i, group] of notes.entries()) {
      const attack = run.attacks[i];
      const [note] = group;
      if (attack == null || !note || group.length > 1 || note.fret === null) continue;
      const { string, fret, midi } = note;
      const touch = midi === null ? null : seenAt(first + attack, midi);
      if (touch && touch.string !== string) {
        found.strings++;
        continue;
      }
      const next = run.attacks.slice(i + 1).find((each) => each !== null);
      if (next != null && next - attack < FINGER_STAYS) continue;
      if (otherFinger(first + attack, { string, fret }, fingers.get(note)?.left)) {
        found.fingers++;
      }
    }
    return found;
  }

  /** The next section, as long as this one. After the last one, the first. */
  function skip() {
    const all = song.bars.length;
    setSection(({ from, to }) => {
      const start = to >= all ? 0 : to;
      return { from: start, to: Math.min(all, start + to - from) };
    });
    clear();
    prepare();
  }
  function clear() {
    setResult(null);
    setMarks(new Map());
  }

  function pause() {
    halt();
    setNow(null);
    setPhase("paused");
    // More plucks of the same order do not resume.
    deafUntil = input.now() + GESTURE_SLOWEST;
  }
  const toggle = () => (phase() === "paused" ? prepare() : pause());
  onToggle(toggle);

  function change(by: number) {
    setLevel(({ bpm }) => ({
      bpm: Math.min(FULL_SPEED, Math.max(SLOWEST_SPEED, bpm + by)),
      streak: 0,
    }));
    prepare();
  }

  onCleanup(
    input.onNote((note: HeardNote) => {
      const midi = Math.round(hzToMidi(note.hz, tuned.a4Hz));
      const last = played.at(-1);
      if (last) last.end = Math.min(last.end, note.attack);
      played.push({ attack: note.attack, midi, end: Number.POSITIVE_INFINITY });
      calm = 0;
      if (note.attack < deafUntil) return;
      if (phase() === "paused") return prepare();
      // An open string that is in the section is not an order while it is played.
      const isAsked = asked.some(({ midis }) =>
        midis.some((each) => pitchClassOf(each) === pitchClassOf(midi)),
      );
      const gesture = phase() === "run" && isAsked ? null : orderOf(midi, note.attack);
      if (gesture === "pause") pause();
      else if (gesture === "skip") skip();
    }),
  );
  onCleanup(
    input.onLevel((level) => {
      calm = level < listening.loudness().gate ? calm + 1 : 0;
      const last = played.at(-1);
      if (!last || calm < STILL_REPORTS) return;
      last.end = Math.min(last.end, input.now() - STILL_REPORTS * REPORT);
    }),
  );
  prepare();

  const bars = () => {
    const { from, to } = section();
    return to - from === 1 ? t().bar(to) : t().barRange(from + 1, to);
  };
  const heading = () => {
    if (phase() === "paused") return t().paused;
    if (phase() === "count") return String(beat() + 1);
    const run = result();
    if (run) return run.clean ? t().answers.right : t().notesRight(run.right, run.asked);
    return bars();
  };
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    const run = result();
    if (!run) return phase() === "ready" ? t().mute : undefined;
    const parts = TROUBLES.flatMap((kind) => {
      const count = run.marks.filter((mark) => mark === kind).length;
      return count > 0 ? [t().songTroubles[kind](count)] : [];
    });
    if (run.extra > 0) parts.push(t().extraNotes(run.extra));
    if (seen().strings > 0) parts.push(t().otherStrings(seen().strings));
    if (seen().fingers > 0) parts.push(t().otherFingers(seen().fingers));
    return parts.join(" · ") || undefined;
  };

  const state = (): PanelState => {
    if (phase() === "paused" || phase() === "ready") return "calm";
    const run = result();
    return run ? (run.clean ? "right" : "wrong") : "ask";
  };

  return (
    <Stage
      class={`song ${phase()}`}
      left={
        <>
          <TempoChoice text={`${level().bpm} %`} by={STEP} onChange={change} />
          <Steps
            label={t().streak(Math.max(0, level().streak), CLEAN_RUNS)}
            total={CLEAN_RUNS}
            done={Array(Math.max(0, level().streak)).fill(true)}
          />
        </>
      }
      buttons={
        <>
          <IconButton icon="skip" label={t().nextSection} onClick={skip} />
          <IconButton
            icon={phase() === "paused" ? "start" : "pause"}
            label={phase() === "paused" ? t().resume : t().pause}
            onClick={toggle}
          />
          <IconButton
            icon="close"
            label={t().stop}
            onClick={() => props.onFinish({ ...section(), speed: level().bpm })}
          />
        </>
      }
      panel={
        <Panel
          state={state()}
          live={false}
          text={heading()}
          icon={phase() === "paused" ? "pause" : undefined}
          note={feedback() ?? name}
        />
      }
      neck={
        <SongTab
          bars={song.bars}
          notes={fitted.notes}
          strings={tuned.strings.length}
          first={section().from}
          last={section().to}
          from={section().from}
          to={section().to}
          now={now()}
          marks={marks()}
          fingers={fingers}
        />
      }
      footer={
        <>
          <HandsFree skip={t().nextSection} />
          <Level input={input} gate={listening.loudness().gate} />
        </>
      }
    />
  );
}
