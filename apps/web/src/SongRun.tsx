import { type HeardNote, soundWasLost } from "@bassup/audio";
import {
  AFTER_PICK,
  type AskedMoment,
  askSong,
  BEFORE_PICK,
  CALM,
  chromaOf,
  clearPart,
  findStrums,
  fitSong,
  judgeSong,
  nextTempo,
  type PlacedNote,
  type PlayedPluck,
  pitchClassOf,
  type SongMark,
  type SongResult,
  songPlace,
  songTime,
  soundsLike,
  startedNote,
} from "@bassup/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { createCues } from "./cues.ts";
import { hearDoubts } from "./doubts.ts";
import { Panel, type PanelState, Stage, Steps } from "./Exercise.tsx";
import { songFingers } from "./fingering.ts";
import { HandsFree } from "./HandsFree.tsx";
import { IconButton } from "./icons.tsx";
import { heardA4, noteOf } from "./intonation.ts";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { listenOrders } from "./orders.ts";
import type { PassResult } from "./passes.ts";
import { saveSong } from "./progress.ts";
import { SongTab } from "./SongTab.tsx";
import { FINGER_STAYS, otherFinger, seenAt } from "./seen.ts";
import { instrument, settings, t, tuning } from "./settings.ts";
import { bpmAt, FULL_SPEED, type KeptSong, type SongPlace, speedAt } from "./songs.ts";
import { listenPlay, loadHearing, notesOfNeck } from "./strumming.ts";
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

/** How far a strum may be from its moment, with the delay of the equipment, in seconds. */
const CHORD_REACH = 0.45;
/** Notes that the detector finds this close to a strum are part of it, in seconds. */
const CHORD_NOTES = [-0.06, 0.2] as const;
/** Before the first beat, in seconds. */
const EARLY = 0.15;

/** Starts the sound of a pass, in seconds. */
const REPLAY = 0.1;

type Phase = "replay" | "yours" | "ready" | "count" | "run" | "result" | "paused";
const TROUBLES = ["wrong", "missed", "early", "late", "short", "long"] as const;

/** Repeats a section of a tablature until it goes well, and then speeds it up. */
export function SongRun(props: {
  song: KeptSong;
  listening: Listening;
  onFinish: (place: SongPlace) => void;
  /** Listens to one pass, that is not part of the progress. */
  test?: {
    /** The count starts now. */
    readonly onStart: () => void;
    readonly onPass: (result: PassResult) => void;
    readonly onSkip: () => void;
  };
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
  /** Every pluck, whether its note was heard or not. */
  let attacks: number[] = [];
  /** When the strings went quiet. */
  let stops: number[] = [];
  /** The sound of the latest pass, from its first beat. */
  const [pass, setPass] = createSignal<{
    samples: Float32Array<ArrayBuffer>;
    sampleRate: number;
    seconds: number;
    place: (seconds: number) => number;
  } | null>(null);
  let silent = 0;
  let calm = 0;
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
  onCleanup(input.onAttack((attack) => attacks.push(attack)));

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
    props.test?.onStart();
    asked = moments;
    const spacing = 60 / (bar.bpm * speed);
    const beats = Math.max(2, Math.round(bar.beats));
    const start = input.now() + LEAD;
    const first = start + beats * spacing;
    const before = input.report();
    played = [];
    attacks = [];
    stops = [];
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
      else void judge(first, seconds, notes, place);
    };
    follow();
  }

  /** Where a note of a bass was not clear, it is heard again. */
  async function hearBass(first: number) {
    if (attacks.length + played.length === 0) return played;
    const late = judgeSong(
      asked,
      played.map((note) => ({ ...note, attack: note.attack - first })),
    );
    const isAsked = (attack: number, midi: number) =>
      asked.some(({ at, midis }, i) => {
        const beat = first + at + late.delay;
        const near = Math.min(
          0.25,
          (at - (asked[i - 1]?.at ?? Number.NEGATIVE_INFINITY)) / 2,
          ((asked[i + 1]?.at ?? Number.POSITIVE_INFINITY) - at) / 2,
        );
        return (
          Math.abs(attack - beat) < near &&
          midis.some((each) => pitchClassOf(each) === pitchClassOf(midi))
        );
      });
    const lost = asked.flatMap(({ at, midis }, i) =>
      midis.length > 0 && late.attacks[i] === null ? [first + at + late.delay] : [],
    );
    const others = played.flatMap(({ attack, midi }) => (isAsked(attack, midi) ? [] : [attack]));
    const seconds = Math.max(0, ...asked.map(({ end }) => end));
    const span = [first - EARLY, first + seconds + LAST_NOTE] as const;
    const heard = await hearDoubts(input, span, played, [...lost, ...others], isAsked);
    return heard.map(({ attack, midi }, i) => {
      const same = played.find((note) => note.attack === attack && note.midi === midi);
      const next = heard[i + 1]?.attack ?? Number.POSITIVE_INFINITY;
      const stop = stops.find((each) => each > attack) ?? Number.POSITIVE_INFINITY;
      return { attack, midi, end: Math.min(same?.end ?? stop, next) };
    });
  }

  /**
   * The detector follows one string. Chords, and a string while others ring, are looked for
   * in the sound: what it heard at that moment is left out.
   */
  async function withRinging(
    first: number,
    sound: { samples: Float32Array; sampleRate: number } | null,
  ) {
    const from = first - EARLY;
    if (settings.instrument === "bass") return hearBass(first);
    if (!sound) return played;
    const hearing = await loadHearing().catch(() => null);
    const { samples, sampleRate } = sound;
    const all = findStrums(
      samples,
      sampleRate,
      attacks.map((attack) => attack - from),
    );
    const neck = notesOfNeck();
    const found = all.flatMap((at, i) => {
      const attack = from + at;
      const near = asked
        .filter((each) => Math.abs(first + each.at - attack) < CHORD_REACH)
        .toSorted((a, b) => Math.abs(first + a.at - attack) - Math.abs(first + b.at - attack));
      const isHeard = played.some(
        (note) =>
          Math.abs(note.attack - attack) < CHORD_NOTES[1] &&
          near.some(({ midis }) => midis.length === 1 && midis[0] === note.midi),
      );
      if (near.length === 0 || isHeard) return [];
      const next = all[i + 1] ?? Number.POSITIVE_INFINITY;
      const piece = ([start, stop]: readonly [number, number]) =>
        samples.subarray(
          Math.max(0, at + start) * sampleRate,
          Math.min(at + stop, next) * sampleRate,
        );
      const chords = near.filter(({ midis }) => midis.length > 1);
      const chroma =
        chords.length > 0 ? chromaOf(piece(clearPart(next - at)), sampleRate, heardA4()) : null;
      const chord = chords.find(({ midis }) =>
        soundsLike(chroma, [...new Set(midis.map(pitchClassOf))]),
      );
      const string =
        hearing && !chord && chords.length < near.length
          ? startedNote(hearing(piece(BEFORE_PICK), piece(AFTER_PICK), sampleRate, heardA4()), neck)
          : null;
      const midi =
        chord?.midis[0] ??
        near.find(({ midis }) => midis.length === 1 && midis[0] === string)?.midis[0];
      const end = Math.min(
        from + next,
        stops.find((stop) => stop > attack) ?? Number.POSITIVE_INFINITY,
      );
      return midi === undefined ? [] : [{ attack, midi, end }];
    });
    const isPart = ({ attack }: { attack: number }) =>
      found.some(
        (each) => attack > each.attack + CHORD_NOTES[0] && attack < each.attack + CHORD_NOTES[1],
      );
    return [...played.filter((note) => !isPart(note)), ...found].sort(
      (a, b) => a.attack - b.attack,
    );
  }

  async function judge(
    first: number,
    seconds: number,
    notes: readonly PlacedNote[][],
    place: (seconds: number) => number,
  ) {
    const sound = await input.sound(first - EARLY, first + seconds + LAST_NOTE).catch(() => null);
    const all = await withRinging(first, sound);
    // It was paused while the sound was read.
    if (phase() !== "run") return;
    const heard = all.map(
      ({ attack, midi, end }): PlayedPluck => ({
        attack: attack - first,
        midi,
        end: Math.min(end, input.now()) - first,
      }),
    );
    const run = judgeSong(asked, heard);
    if (run.asked > 0 && heard.every(({ attack }) => attack < 0)) {
      silent++;
      return silent >= SILENT_RUNS ? wait() : prepare();
    }
    silent = 0;
    setNow(null);
    setResult(run);
    if (!props.test) {
      void saveSong({
        speed: Math.round(level().bpm),
        notes: run.asked,
        right: run.right,
        extra: run.extra,
        clean: run.clean,
        ms: Math.round(1000 * seconds),
      });
    }
    // As late as the equipment, so the marks and the sound go together.
    const late = run.delay + EARLY;
    setPass(
      sound && {
        samples: sound.samples.slice(Math.round(late * sound.sampleRate)),
        sampleRate: sound.sampleRate,
        seconds,
        place,
      },
    );
    setSeen(look(first, notes, run));
    setMarks(
      new Map(notes.flatMap((group, i) => group.map((note) => [note, run.marks[i] ?? "free"]))),
    );
    setLevel((level) => {
      const next = nextTempo(level, run);
      return { ...next, bpm: Math.min(Math.max(FULL_SPEED, level.bpm), next.bpm) };
    });
    setPhase("result");
    if (settings.sounds && run.clean) cues.play("right");
    const { test } = props;
    const start = first - EARLY;
    const result = {
      from: start,
      to: first + seconds + LAST_NOTE,
      right: run.right,
      all: run.asked,
      extra: run.extra,
      clean: run.clean,
      detail: {
        /** Second and pitches of each one, and what the app said. */
        asked: asked.map(({ at, midis }, i) => [at + EARLY, midis, run.marks[i] ?? null]),
        heard: heard.map(({ attack, midi, end }) => [attack + EARLY, midi, end + EARLY]),
        delay: run.delay,
      },
    };
    timer = setTimeout(() => (test ? test.onPass(result) : prepare()), RESULT);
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

  /** Plays the latest pass over its marks, and then waits. */
  function replay() {
    const last = pass();
    if (!last) return;
    halt();
    setPhase("replay");
    const start = cues.now() + REPLAY;
    cues.sample(last.samples, last.sampleRate, REPLAY);
    const follow = () => {
      const passed = cues.now() - start;
      if (passed >= last.seconds) return pause();
      setNow(last.place(Math.max(0, passed)));
      frame = requestAnimationFrame(follow);
    };
    follow();
  }

  /** The next section, as long as this one. After the last one, the first. */
  function skip() {
    if (props.test) return props.test.onSkip();
    const all = song.bars.length;
    setSection(({ from, to }) => {
      const start = to >= all ? 0 : to;
      return { from: start, to: Math.min(all, start + to - from) };
    });
    clear();
    prepare();
  }
  function clear() {
    setPass(null);
    setResult(null);
    setMarks(new Map());
  }

  function pause() {
    halt();
    setNow(null);
    setPhase("paused");
  }
  /** Nobody plays: it starts with the first note. */
  function wait() {
    halt();
    setNow(null);
    setPhase("yours");
  }
  const toggle = () => (phase() === "paused" ? prepare() : pause());
  /** What plays is the app. */
  const isDeaf = () => phase() === "replay";
  onToggle(toggle, () => phase() === "paused" || phase() === "yours");

  const written = () => song.bars[section().from]?.bpm || FULL_SPEED;
  function change(bpm: number) {
    setLevel({ bpm: speedAt(bpm, written()), streak: 0 });
    prepare();
  }

  onCleanup(
    listenPlay(input, () => {
      if (phase() === "yours") prepare();
    }),
  );
  onCleanup(
    input.onNote((note: HeardNote) => {
      const midi = noteOf(note.hz, (each) => asked.some(({ midis }) => midis.includes(each)));
      const last = played.at(-1);
      if (last) last.end = Math.min(last.end, note.attack);
      played.push({ attack: note.attack, midi, end: Number.POSITIVE_INFINITY });
      calm = 0;
      if (phase() === "yours") return prepare();
      if (phase() === "paused" || isDeaf()) return;
      // An open string that is in the section is not an order while it is played.
      const isAsked = asked.some(({ midis }) =>
        midis.some((each) => pitchClassOf(each) === pitchClassOf(midi)),
      );
      if (!(phase() === "run" && isAsked) && orderOf(midi, note.attack)) skip();
    }),
  );
  onCleanup(
    input.onLevel((level) => {
      calm = level < listening.loudness().gate ? calm + 1 : 0;
      const last = played.at(-1);
      if (calm === STILL_REPORTS) stops.push(input.now() - STILL_REPORTS * REPORT);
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
    if (phase() === "yours") return t().yourTurn;
    if (phase() === "count") return String(beat() + 1);
    const run = result();
    if (run) return run.clean ? t().answers.right : t().notesRight(run.right, run.asked);
    return bars();
  };
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    if (phase() === "yours") return t().yourTurnHint;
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
    if (phase() === "paused" || phase() === "ready" || phase() === "replay") return "calm";
    const run = result();
    return run ? (run.clean ? "right" : "wrong") : "ask";
  };

  return (
    <Stage
      class={`song ${phase()}`}
      left={
        <>
          <TempoChoice bpm={bpmAt(level().bpm, written())} onChange={change}>
            <small>{Math.round(level().bpm)} %</small>
          </TempoChoice>
          <Steps
            label={t().streak(Math.max(0, level().streak), CALM.clean)}
            total={CALM.clean}
            done={Array(Math.max(0, level().streak)).fill(true)}
          />
        </>
      }
      buttons={
        <>
          <Show when={pass()}>
            <IconButton icon="sound" label={t().hearPass} onClick={replay} />
          </Show>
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
