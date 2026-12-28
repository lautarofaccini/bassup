import { CERTAIN, type HeardNote, loudestAfter, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  CALM,
  CHORDS,
  exerciseSteps,
  type FittedChord,
  gridOf,
  hearStrums,
  isOnTime,
  judgeLegato,
  judgeTempo,
  judgeVolume,
  type LegatoNote,
  nextTempo,
  type PitchClass,
  paceOf,
  pitchClassOf,
  playedInstead,
  QUICK,
  type Step,
  seriesOf,
  TEMPO_TRIES,
  type TechniqueEvent,
  type TempoResult,
  tempoAfter,
} from "@bassup/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { createCues, soundOf } from "./cues.ts";
import { hearDoubts } from "./doubts.ts";
import {
  Beats,
  Coming,
  Instead,
  Panel,
  type PanelState,
  Stage,
  Steps,
  shortName,
  Where,
} from "./Exercise.tsx";
import { fingersOf } from "./fingering.ts";
import { HandsFree } from "./HandsFree.tsx";
import { HelpButton } from "./Help.tsx";
import { Icon, IconButton } from "./icons.tsx";
import { heardA4, knowNote, noteOf } from "./intonation.ts";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { labelOf, Neck } from "./Neck.tsx";
import { chordTitle, noteName, stepName, stepTitle } from "./names.ts";
import { listenOrders } from "./orders.ts";
import type { PassResult } from "./passes.ts";
import { isExperienced } from "./plan.ts";
import { type Past, startSession } from "./progress.ts";
import { createClock, type Limit, type Result } from "./questions.ts";
import { Series, seriesHeading, seriesHint } from "./Series.tsx";
import { FINGER_STAYS, otherFinger, seenAt } from "./seen.ts";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";
import { chordSounds, hearAgain, listenPlay } from "./strumming.ts";
import { TempoChoice } from "./TempoChoice.tsx";
import { recognizeBetween } from "./techniques.ts";

const COUNT_IN = 4;
/** Of the notes of a series about volume, those that may be softer or louder. */
const UNEVEN = 0.2;
/** Seconds to get the hands ready before the count. */
const LEAD = 0.4;
/** Before the first beat, for who comes in early, in seconds. */
const EARLY = 0.15;
/** Stands for a chord that is none of the series. */
const NO_CHORD = 11;
/** After the last beat, for the latest note to arrive. */
const LAST_NOTE = 0.8;
/** Time to read the result. */
const RESULT = 7000;
/** The same when there is nothing to fix. */
const PRAISE = 2200;
/** A mistake is told for this many beats, if the right note does not come before. */
const TOLD_BEATS = 2;
/** Runs without a sound before it waits for the player. */
const SILENT_RUNS = 2;
/** Series that an evaluation repeats because the computer lost sound. */
const EXCUSED = 4;
/** The latest bend is heard whole, in seconds. */
const LAST_MOVE = 0.4;
/** Failed tries before it goes on to the next series. */
const TRIES = 3;
/** Faster or slower than this from start to end is worth telling: in ms, and of each note. */
const DRIFT = 100;
const DRIFT_PART = 0.2;

/** Of each note of the example, against the space that it has. */
const EXAMPLE_LENGTH = 0.8;
/** To see that the example ended, in seconds. */
const EXAMPLE_END = 0.8;
/** The microphone hears the end of the example this late, in seconds. */
const EXAMPLE_ECHO = 0.4;

type Phase = "example" | "yours" | "ready" | "count" | "run" | "result" | "paused";

export interface TempoSummaryData {
  readonly bpm: number;
  readonly runs: number;
  readonly clean: number;
}

/** Series with a metronome. Nothing is corrected until the end of each one. */
export function Tempo(props: {
  exercise: Exercise;
  listening: Listening;
  past: Past;
  limit?: Limit | undefined;
  onLimit?: (result: Result) => void;
  /** Finds out whether it is known at this tempo. */
  assess?:
    | {
        readonly title: string;
        readonly bpm: number;
        readonly onVerdict: (passed: boolean, result: Result) => void;
      }
    | undefined;
  /** Listens to one series at this tempo, that is not part of the progress. */
  test?: {
    readonly title: string;
    readonly bpm: number;
    /** Plays the example before. */
    readonly shows: boolean;
    /** The count starts now. */
    readonly onStart: () => void;
    readonly onPass: (result: PassResult) => void;
    readonly onSkip: () => void;
  };
  onFinish: (summary: TempoSummaryData, result: Result) => void;
}) {
  const { exercise, listening, past } = props;
  const { input } = listening;
  const tuned = tuning();
  const { bpm: firstBpm, notesPerBeat } = exercise.tempo ?? { bpm: 60, notesPerBeat: 1 };
  const all = seriesOf(exerciseSteps(exercise, instrument(), tuned, neckOptions(exercise)));
  const handsOf = fingersOf(exercise, all.flat());
  const { test } = props;
  const session = test ? null : startSession(exercise, listening);
  onCleanup(() => session?.end());
  const clock = createClock();
  const answers: boolean[] = [];
  const outcome = (): Result => ({ progress: new Map(), answers, ms: clock.tick() });
  const cues = createCues();
  onCleanup(cues.close);
  const orderOf = listenOrders(tuned);

  const pace = isExperienced() ? QUICK : CALM;
  const fixed = props.assess ?? test;
  const [level, setLevel] = createSignal(
    fixed ? { bpm: fixed.bpm, streak: 0 } : tempoAfter(firstBpm, past.runs, pace),
  );
  const [index, setIndex] = createSignal(past.runs.length % Math.max(1, all.length));
  const series = () => all[index()] ?? [];
  const grid = () => gridOf(series(), 4 * notesPerBeat);
  const [phase, setPhase] = createSignal<Phase>("ready");
  /** Place of the bar that is on now, in the count too. */
  const [pulse, setPulse] = createSignal<number | null>(null);
  /** Beat of the count or place of the series that is on now. */
  const [current, setCurrent] = createSignal(0);
  const [result, setResult] = createSignal<TempoResult | null>(null);
  /** What was played instead of each note that is missing, and how many went in each beat. */
  const [others, setOthers] = createSignal<readonly (number | null)[]>([]);
  const [paced, setPaced] = createSignal<number | null>(null);
  const [totals, setTotals] = createSignal({ runs: 0, clean: 0 });
  /** A note that is not of the series, and the one that goes there. */
  const [wrong, setWrong] = createSignal<{ played: string; asked: string } | null>(null);
  /** The latest of them: it is told again at the end. */
  let mistake: { played: string; asked: string } | null = null;
  let toldUntil = 0;
  /** The place whose beat is the closest one now. */
  let nearest = 0;
  /** The place of the latest right note. */
  const [hit, setHit] = createSignal<number | null>(null);
  /** The series is not the same as the one before. */
  const [isNew, setIsNew] = createSignal(false);
  let latest: readonly Step[] | null = null;
  /** Right notes that the camera saw on another string. */
  const [other, setOther] = createSignal(0);
  /** Those that were plucked again, or did not move. */
  const [plain, setPlain] = createSignal(0);
  /** Those that were softer or louder than the others. */
  const [volume, setVolume] = createSignal({ soft: 0, loud: 0 });
  /** Those with a finger that is not the comfortable one. */
  const [fingers, setFingers] = createSignal(0);
  /** Who never played it sees first how it goes. */
  let isShown = test ? !test.shows : Boolean(props.assess) || past.passed || past.runs.length > 0;
  let tested: PassResult | null = null;
  let played: { attack: number; midi: number; hz: number }[] = [];
  /** Every pluck, whether its note was heard or not. */
  let attacks: number[] = [];
  let tries = 0;
  let silent = 0;
  let excused = 0;
  /** Notes from before this do not start a series. */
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

  function prepare() {
    halt();
    clock.tick();
    setPhase("ready");
    setResult(null);
    setWrong(null);
    if (!isShown) return showExample();
    stopWaiting = whenStill(listening, count);
  }

  /** Plays the series once at its tempo, to know how it goes against the clicks. */
  function showExample() {
    halt();
    setResult(null);
    setWrong(null);
    const spacing = 60 / level().bpm / notesPerBeat;
    const steps = series();
    const slots = steps.map(({ slot }, i) => slot ?? i);
    const places = grid().length;
    // What goes between the beats is only understood after hearing them.
    const count = notesPerBeat > 1 || grid().includes(null) ? COUNT_IN * notesPerBeat : 0;
    const lead = LEAD + count * spacing;
    setPhase("example");
    setCurrent(-1);
    cues.strum(
      steps.flatMap((step, i) => {
        const midi = pitchOf(step);
        const at = slots[i] ?? i;
        if (step.shape) {
          const next = (slots[i + 1] ?? places) - at;
          return chordSounds(step.shape, {
            at: at * spacing,
            length: 0.95 * next * spacing,
            stroke: handsOf(step)?.right,
          });
        }
        if (midi === null) return [];
        // A slide is a single sound that goes from one fret to the other.
        if (step.how === "slide") return [];
        const next = steps[i + 1];
        const slides = next?.how === "slide" ? pitchOf(next) : null;
        const length = (slides === null ? EXAMPLE_LENGTH : 1 + EXAMPLE_LENGTH) * spacing;
        return [
          {
            at: at * spacing,
            length,
            midi,
            ...(slides !== null && { to: slides }),
            ...soundOf({ fret: 0, how: step.how ?? undefined }),
          },
        ];
      }),
      tuned.a4Hz,
      lead,
    );
    const bar = 4 * notesPerBeat;
    for (let i = -count; i < places; i += notesPerBeat) {
      cues.click(lead + i * spacing, i % bar === 0 ? "exampleAccent" : "example");
    }
    const start = cues.now() + lead;
    const follow = () => {
      const at = (cues.now() - start) / spacing;
      setPulse(at < -count || at >= places ? null : Math.floor(at));
      setCurrent(Math.min(places, Math.max(-1, Math.floor(at))));
      if (at < places + EXAMPLE_END / spacing) {
        frame = requestAnimationFrame(follow);
        return;
      }
      yours();
    };
    follow();
  }

  /** The example ended, or nobody plays: the player decides when to start. */
  function yours() {
    halt();
    setWrong(null);
    setResult(null);
    isShown = true;
    deafUntil = input.now() + EXAMPLE_ECHO;
    setPhase("yours");
  }

  function pitchOf({ at: [place], midi }: Step): number | null {
    const open = place && tuned.strings[place.string];
    return midi ?? (open ? open.midi + place.fret : null);
  }

  function count() {
    const steps = series();
    if (steps.length === 0) return;
    setIsNew(latest !== null && latest !== steps);
    latest = steps;
    mistake = null;
    setHit(null);
    test?.onStart();
    const { bpm } = level();
    const beat = 60 / bpm;
    const spacing = beat / notesPerBeat;
    const start = input.now() + LEAD;
    const first = start + COUNT_IN * beat;
    const chords = chordsOf(steps);
    const asked = steps.map(({ pitchClass, slot, shape }, i) => ({
      at: first + (slot ?? i) * spacing,
      // The place of the chord in the list, instead of its notes.
      pitchClass: shape ? chords.findIndex((each) => isSame(each, shape)) : pitchClass,
    }));
    const end = asked.at(-1)?.at ?? first;
    const places = grid().length;
    const isLegato = steps.some(({ how }) => how !== null);
    const ending = end + LAST_NOTE + (isLegato ? spacing / 2 + LAST_MOVE : 0);
    const span = [first - EARLY, end + LAST_NOTE] as const;
    const before = input.report();
    played = [];
    attacks = [];
    for (let i = 0; i < COUNT_IN; i++) {
      cues.click(LEAD + i * beat, i === 0 ? "accent" : "count");
      for (let part = 1; part < notesPerBeat; part++) {
        cues.click(LEAD + i * beat + part * spacing, "part");
      }
    }
    if (settings.metronome) {
      for (let at = first; at <= end + 0.001; at += beat) cues.click(at - start + LEAD, "beat");
    }
    setCurrent(-1);
    setPulse(null);
    setPhase("count");

    const follow = () => {
      const now = input.now();
      const place = Math.floor((now - first) / spacing);
      setPulse(now < start || place >= places ? null : place);
      if (now >= first) {
        setPhase("run");
        const passed = (now - first) / spacing;
        nearest = Math.min(places - 1, Math.round(passed));
        setCurrent(Math.min(places - 1, Math.floor(passed)));
        if (now > toldUntil) setWrong(null);
      }
      if (now < ending) {
        frame = requestAnimationFrame(follow);
        return;
      }
      // By now it is known how the instrument is tuned.
      played = played.map((note) => ({ ...note, midi: noteOf(note.hz, isOfSeries) }));
      if (isLegato) {
        void recognizeBetween(listening, first - EARLY, ending)
          .catch(() => null)
          .then((events) => finish(played, events));
      } else if (chords.length === 0 && settings.instrument === "bass") {
        void hearSeries(asked, spacing, span).then(finishSeries);
      } else if (chords.length === 0) {
        const isRight = (attack: number, midi: number) =>
          asked.some(
            ({ at, pitchClass }) =>
              pitchClass === pitchClassOf(midi) && Math.abs(at - attack) < spacing,
          );
        void hearAgain(input, span, attacks, played, isRight).then(finishSeries);
      } else void hearChords(chords, asked, first - EARLY, end + LAST_NOTE).then(finish);
    };
    const finishSeries = async (heard: readonly { attack: number; midi: number }[]) => {
      finish(heard, null, await volumeOf(heard, span));
    };
    const finish = (
      heard: readonly { attack: number; midi: number }[],
      events: readonly TechniqueEvent[] | null = null,
      { soft, loud } = { soft: 0, loud: 0 },
    ) => {
      // It was paused while the sound was read.
      if (phase() !== "run") return;
      const legato = asked.map((note, i): LegatoNote => {
        const step = steps[i];
        return { ...note, midi: (step && pitchOf(step)) ?? 0, how: step?.how ?? null };
      });
      const judged = events
        ? judgeLegato(legato, heard, events, spacing)
        : { ...judgeTempo(asked, heard, spacing), plain: 0 };
      setVolume({ soft, loud });
      const uneven = soft + loud;
      const run = {
        ...judged,
        clean: judged.clean && uneven <= UNEVEN * asked.length,
        perfect: judged.perfect && uneven === 0,
      };
      setPlain(run.plain);
      setOthers(chords.length > 0 ? [] : playedInstead(asked, heard, run, spacing));
      const isPlain = chords.length === 0 && !isLegato && !grid().includes(null);
      setPaced(isPlain && !run.clean ? paceOf(heard, spacing, notesPerBeat) : null);
      if (soundWasLost(before, input.report()) && !isEnough(run)) return prepare();
      const seen = run.notes.map(({ right, lateMs }, i) => {
        if (steps[i]?.shape) return null;
        const place = steps[i]?.at[0];
        const midi = steps[i] && pitchOf(steps[i]);
        if (!right || !place || midi == null) return null;
        const attack = (asked[i]?.at ?? 0) + run.offset + (lateMs ?? 0) / 1000;
        const touch = seenAt(attack, midi);
        if (touch && touch.string !== place.string) return "string";
        const stays =
          (asked[i + 1]?.at ?? Number.POSITIVE_INFINITY) - (asked[i]?.at ?? 0) >= FINGER_STAYS;
        return stays && otherFinger(attack, place, handsOf(steps[i])?.left) ? "finger" : null;
      });
      setOther(seen.filter((each) => each === "string").length);
      setFingers(seen.filter((each) => each === "finger").length);
      const at = (seconds: number) => Number((seconds - start).toFixed(3));
      tested = {
        from: start,
        to: ending,
        right: run.right,
        all: run.notes.length,
        extra: run.extra,
        clean: run.clean,
        detail: {
          notesPerBeat,
          /** Second, name and technique of each one, whether it was right and how late. */
          asked: asked.map((note, i) => [
            at(note.at),
            steps[i] && stepName(steps[i]),
            steps[i]?.how ?? null,
            run.notes[i]?.right,
            run.notes[i]?.lateMs ?? null,
          ]),
          heard: heard.map(({ attack, midi }) => [at(attack), midi]),
          ...(events && {
            techniques: events.map((event) => ({ ...event, at: at(event.at) })),
          }),
          /** Right notes that came too early or too late. */
          off: run.notes.filter(({ right }) => right).length - run.steady,
          spreadMs: run.spreadMs,
          driftMs: run.driftMs,
          offsetMs: Math.round(1000 * run.offset),
          plain: run.plain,
          soft,
          loud,
          otherStrings: other(),
          otherFingers: fingers(),
        },
      };
      judge(run, bpm);
    };
    follow();
  }

  /** In the exercises about it, how even it was. */
  async function volumeOf(
    heard: readonly { attack: number; midi: number }[],
    span: readonly [number, number],
  ) {
    if (exercise.kind !== "pulse" || !exercise.even) return undefined;
    // What was played during the count is not of the series.
    const inside = heard.filter(({ attack }) => attack >= span[0] && attack < span[1]);
    const sound = await input.sound(...span).catch(() => null);
    if (!sound) return undefined;
    const notes = inside.map(({ attack, midi }) => ({
      midi,
      level: loudestAfter(sound, attack - span[0]),
    }));
    return judgeVolume(notes) ?? undefined;
  }

  /** The notes of a series on a bass. Those that were not clear are heard again. */
  function hearSeries(
    asked: readonly { at: number; pitchClass: PitchClass }[],
    spacing: number,
    span: readonly [number, number],
  ) {
    const { notes, offset } = judgeTempo(asked, played, spacing);
    const isAsked = (attack: number, midi: number) =>
      asked.some(
        ({ at, pitchClass }) =>
          pitchClass === pitchClassOf(midi) && Math.abs(attack - at - offset) < spacing / 2,
      );
    const lost = asked.flatMap(({ at }, i) => (notes[i]?.right ? [] : [at + offset]));
    const others = played.flatMap(({ attack, midi }) => (isAsked(attack, midi) ? [] : [attack]));
    // Nobody played.
    const doubts = attacks.length + played.length > 0 ? [...lost, ...others] : [];
    return hearDoubts(input, span, played, doubts, isAsked);
  }

  /** The strums of a series, with the place of their chord in the list. */
  async function hearChords(
    chords: readonly FittedChord[],
    asked: readonly { at: number; pitchClass: number }[],
    from: number,
    to: number,
  ) {
    const sound = await input.sound(from, to).catch(() => null);
    if (sound) {
      const { samples, sampleRate } = sound;
      const plucks = attacks.map((attack) => attack - from);
      return hearStrums(samples, sampleRate, heardA4(), chords, plucks).map(({ at, chord }) => ({
        attack: from + at,
        midi: chord ?? NO_CHORD,
      }));
    }
    // One note of the chord that goes there is enough.
    return played.map(({ attack, midi }) => {
      const near = asked.toSorted((a, b) => Math.abs(a.at - attack) - Math.abs(b.at - attack))[0]
        ?.pitchClass;
      const chord = near === undefined ? undefined : chords[near];
      return { attack, midi: near !== undefined && has(chord, midi) ? near : NO_CHORD };
    });
  }

  /** In an evaluation, a series that went well despite the lost sound is enough. */
  function isEnough(run: TempoResult): boolean {
    if (test) return excused++ >= EXCUSED;
    if (!props.assess) return false;
    return isOnTime(run) || excused++ >= EXCUSED;
  }

  function judge(run: TempoResult, bpm: number) {
    if (run.right === 0 && run.extra === 0) {
      silent++;
      return silent >= SILENT_RUNS ? yours() : prepare();
    }
    silent = 0;
    session?.run({
      bpm,
      notesPerBeat,
      notes: run.notes.length,
      right: run.right,
      extra: run.extra,
      spreadMs: run.spreadMs,
      driftMs: run.driftMs,
      offsetMs: Math.round(1000 * run.offset),
      clean: run.clean,
    });
    answers.push(run.clean);
    setTotals(({ runs, clean }) => ({ runs: runs + 1, clean: clean + (run.clean ? 1 : 0) }));
    setLevel((now) => nextTempo(now, run, pace));
    setResult(run);
    setPhase("result");
    if (settings.sounds && isGood(run)) deafUntil = input.now() + cues.play("right");
    tries = run.clean ? 0 : tries + 1;
    timer = setTimeout(
      () => {
        const { limit, assess } = props;
        const { ms } = outcome();
        if (test && tested) test.onPass(tested);
        else if (assess && (isOnTime(run) || answers.length >= TEMPO_TRIES)) {
          assess.onVerdict(isOnTime(run), outcome());
        } else if (assess) prepare();
        else if (limit && (ms >= limit.ms || answers.length >= limit.answers))
          props.onLimit?.(outcome());
        else if (tries === 0 || tries >= TRIES) skip();
        else prepare();
      },
      isGood(run) ? PRAISE : RESULT,
    );
  }

  function skip() {
    if (props.assess) return props.assess.onVerdict(false, outcome());
    if (test) return test.onSkip();
    tries = 0;
    setIndex((now) => (now + 1) % Math.max(1, all.length));
    prepare();
  }

  function pause() {
    halt();
    setWrong(null);
    setResult(null);
    setPhase("paused");
  }

  const toggle = () => (phase() === "paused" ? prepare() : pause());
  onToggle(toggle, () => phase() === "paused" || phase() === "yours");

  const isOfSeries = (midi: number) =>
    series().some(({ pitchClass, shape }) =>
      shape ? has(shape, midi) : pitchClass === pitchClassOf(midi),
    );

  /** Tells a note that is not one of those around this moment. */
  function check(midi: number, { hz, clarity }: HeardNote) {
    // While others ring the detector is not sure: it is heard again at the end.
    if (series()[0]?.shape || isHeld()) return;
    const at = now();
    const near = series().slice(Math.max(0, at - 1), at + 2);
    if (near.some(({ pitchClass }) => pitchClass === pitchClassOf(midi))) {
      knowNote(hz, midi);
      setWrong(null);
      setHit(nearest);
      return;
    }
    const asked = series()[at];
    // A string that is pulled aside goes through other notes.
    if (!asked || asked.how === "bend" || asked.how === "vibrato") return;
    // Who is not sure does not correct. What was doubtful is heard again at the end.
    if (settings.instrument === "bass" && clarity < CERTAIN) return;
    mistake = { played: noteName(midi), asked: noteName(asked.pitchClass) };
    toldUntil = input.now() + (TOLD_BEATS * 60) / level().bpm;
    setHit(null);
    setWrong(mistake);
  }

  function change(bpm: number) {
    setLevel({ bpm, streak: 0 });
    tries = 0;
    prepare();
  }

  onCleanup(input.onAttack((attack) => attacks.push(attack)));
  onCleanup(
    listenPlay(input, (attack) => {
      if (attack < deafUntil) return;
      if (phase() === "yours") prepare();
    }),
  );
  onCleanup(
    input.onNote((note: HeardNote) => {
      const midi = noteOf(note.hz, isOfSeries);
      played.push({ attack: note.attack, midi, hz: note.hz });
      if (note.attack < deafUntil) return;
      if (phase() === "yours") return prepare();
      if (phase() === "paused" || phase() === "example") return;
      // During a series, quick repeated notes may be the exercise.
      if (!(phase() === "run" && isOfSeries(midi)) && orderOf(midi, note.attack)) skip();
      else if (phase() === "run") check(midi, note);
    }),
  );
  onCleanup(halt);
  prepare();

  /** An evaluation asks for the tempo, not for a perfect series. */
  const isGood = (run: TempoResult | null) => run && (props.assess ? isOnTime(run) : run.clean);
  const isMoving = () => phase() === "run" || phase() === "example";
  /** The note that is on, or the one before a rest. */
  const now = () => {
    if (!isMoving()) return 0;
    return (
      grid()
        .slice(0, current() + 1)
        .findLast((note) => note !== null) ?? 0
    );
  };
  const isResting = () => isMoving() && grid()[current()] === null;
  /** What comes after the note that is on, while the example shows how to get there. */
  const following = () =>
    phase() === "example" && !hasChords() && !isHeld() ? (series()[now() + 1]?.at ?? []) : [];
  /** The hand holds a chord and its strings go one by one. */
  const isHeld = () => series()[0]?.rings === true;
  /** Not every place has a note. */
  const hasGaps = () => grid().includes(null);
  const hasChords = () => series().some(({ shape }) => shape);
  /** The chord that comes after the one that is on. */
  const nextChord = () => {
    const on = series()[now()]?.shape;
    const next = series()
      .slice(now())
      .find(({ shape }) => shape && on && !isSame(shape, on))?.shape;
    return next ? t().nextChord(chordTitle(next.root, next.chord)) : undefined;
  };
  const hands = () => (isResting() || phase() === "paused" ? undefined : handsOf(series()[now()]));
  const places = () =>
    (series()[now()]?.at ?? []).map((place, i) => {
      const step = series()[now()];
      const finger = step?.shape ? step.shape.fingers[i] : (step?.finger ?? hands()?.left);
      return { ...place, label: labelOf(place.fret, finger), finger };
    });
  /** A note that was repeated is about to change: who is used to it needs to see it before. */
  const coming = () => {
    const [before, on, next] = [now() - 1, now(), now() + 1].map((i) => series()[i]);
    if (phase() !== "run" || isResting() || hasChords() || isHeld()) return null;
    if (!before || !on || !next) return null;
    const [was, is, will] = [before, on, next].map(seriesHeading);
    const isRepeated = was === is && before.string === on.string;
    return isRepeated && will !== is ? will : null;
  };
  const title = () => {
    const step = series()[now()];
    return step ? stepTitle(step) : "";
  };
  const isPassed = () => isGood(result()) === true;
  const instead = () => (phase() === "run" ? wrong() : null);
  const state = (): PanelState => {
    if (phase() === "paused" || phase() === "ready" || phase() === "example") return "calm";
    // It turns red when it is time to play.
    if (phase() === "count") return "calm";
    if (result()) return isPassed() ? "right" : "wrong";
    if (instead()) return "wrong";
    // Who comes a bit early hears it before its place starts.
    const right = hit();
    if (phase() === "run" && right !== null && right >= current()) return "right";
    return isResting() ? "calm" : "ask";
  };
  const heading = () => {
    if (phase() === "paused") return t().paused;
    if (phase() === "yours") return t().yourTurn;
    if (isResting()) return t().rest;
    const run = result();
    if (run) {
      const rights = hasChords() ? t().chordsRight : t().notesRight;
      if (!isPassed()) return rights(run.right, run.notes.length);
      return run.perfect ? t().clean : t().answers.right;
    }
    return seriesHeading(series()[now()]);
  };
  /** What was missing in the notes that sounded like any other. */
  const plainText = () => {
    const hows = new Set(series().map(({ how }) => how));
    if (hows.has("bend")) return t().shortBends(plain());
    return hows.has("vibrato") ? t().stillNotes(plain()) : t().pluckedAgain(plain());
  };
  /** Under each note, once it is over: right, off the pulse, or what was played instead. */
  const verdictOf = (note: number): string => {
    const each = result()?.notes[note];
    const midi = others()[note];
    if (!each?.right) return midi == null ? "–" : shortName(noteName(midi));
    return each.onTime ? "✓" : (each.lateMs ?? 0) < 0 ? t().early : t().tardy;
  };
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    if (phase() === "yours") return t().yourTurnHint;
    if (phase() === "ready") return t().mute;
    if (phase() === "example") return <span class="watch">{t().example}</span>;
    const run = result();
    const how = phase() === "run" || phase() === "count" ? series()[now()]?.how : null;
    if (!run && how && !wrong()) return t().tabTechniques[how];
    if (!run) return wrong() ? undefined : (seriesHint(series()) ?? nextChord());
    const parts = [];
    const pace = paced();
    // Everything else follows from this.
    if (pace !== null) return t().otherPace(pace, notesPerBeat);
    const missed = others().findIndex((each) => each !== null);
    const [midi, asked] = [others()[missed], series()[missed]];
    if (midi != null && asked) {
      parts.push(t().noteInstead(missed + 1, noteName(midi), noteName(asked.pitchClass)));
    } else if (mistake && run.right < run.notes.length) {
      parts.push(t().playedInstead(mistake.played, mistake.asked));
    }
    const off = run.notes.filter(({ right, onTime }) => right && !onTime);
    const early = off.filter(({ lateMs }) => (lateMs ?? 0) < 0).length;
    if (!isGood(run) && early > 0) parts.push(t().earlyNotes(early));
    if (!isGood(run) && off.length > early) parts.push(t().lateNotes(off.length - early));
    const drift = Math.max(DRIFT, (DRIFT_PART * 60_000) / level().bpm / notesPerBeat);
    if (run.right > 2 && run.driftMs > drift) parts.push(t().drags);
    if (run.right > 2 && run.driftMs < -drift) parts.push(t().rushes);
    if (!isGood(run) && run.extra > 0) {
      parts.push(hasChords() ? t().extraStrums(run.extra) : t().extraNotes(run.extra));
    }
    if (volume().soft > 0) parts.push(t().softNotes(volume().soft));
    if (volume().loud > 0) parts.push(t().loudNotes(volume().loud));
    if (plain() > 0) parts.push(plainText());
    if (other() > 0) parts.push(t().otherStrings(other()));
    if (fingers() > 0) parts.push(t().otherFingers(fingers()));
    return parts.join(" · ");
  };

  return (
    <Stage
      class={`tempo ${phase()} ${isPassed() ? "right" : ""} ${isGood(result()) === false || wrong() ? "mistake" : ""}`}
      left={
        <Show
          when={fixed}
          fallback={
            <>
              <TempoChoice bpm={level().bpm} onChange={change} />
              <Steps
                label={t().streak(Math.max(0, level().streak), pace.clean)}
                total={pace.clean}
                done={Array(Math.max(0, level().streak)).fill(true)}
              />
            </>
          }
        >
          {(now) => (
            <span>
              {now().title}
              {props.assess && ` · ${t().bpm(level().bpm)}`}
            </span>
          )}
        </Show>
      }
      buttons={
        <>
          <Show
            when={props.assess}
            fallback={
              <>
                <HelpButton exercise={exercise} onOpen={pause} />
                <IconButton icon="eye" label={t().seeExample} onClick={showExample} />
                <IconButton icon="skip" label={t().skipPart} onClick={skip} />
              </>
            }
          >
            <button type="button" onClick={skip}>
              {t().cannot}
            </button>
          </Show>
          <IconButton
            icon={phase() === "paused" ? "start" : "pause"}
            label={phase() === "paused" ? t().resume : t().pause}
            onClick={toggle}
          />
          <IconButton
            icon="close"
            label={t().stop}
            onClick={() => props.onFinish({ bpm: level().bpm, ...totals() }, outcome())}
          />
        </>
      }
      panel={
        <Panel
          state={state()}
          live={false}
          text={heading()}
          icon={phase() === "paused" ? "pause" : undefined}
          quiet={
            instead() ? t().playedInstead(wrong()?.played ?? "", wrong()?.asked ?? "") : undefined
          }
          note={
            <>
              <Show when={phase() === "count" && isNew()} fallback={feedback()}>
                <b class="changed">{t().noteChanges}</b>
              </Show>
              <Show when={isMoving() || phase() === "count"}>
                <Beats parts={notesPerBeat} now={pulse()} />
              </Show>
              <Show when={phase() === "yours"}>
                <button type="button" class="primary" onClick={prepare}>
                  <Icon name="start" />
                  {t().start}
                </button>
              </Show>
            </>
          }
        >
          {instead() ? (
            <Instead played={instead()?.played ?? ""} asked={instead()?.asked ?? null} />
          ) : coming() ? (
            <Coming now={heading()} next={coming() ?? ""} />
          ) : null}
        </Panel>
      }
      side={
        <div class="side">
          <Where
            title={title()}
            string={hasChords() ? null : series()[now()]?.at[0]?.string}
            hands={hands()}
          />
          <div class="score">
            <p class="per-beat">
              {hasGaps() ? t().placesPerBeat(notesPerBeat) : t().notesPerBeat(notesPerBeat)}
            </p>
            <Series
              steps={series()}
              grid={grid()}
              notesPerBeat={notesPerBeat}
              active={isMoving() ? current() : null}
              result={result()}
              under={hasChords() ? undefined : verdictOf}
              fingers={series().map((step) => handsOf(step)?.right ?? null)}
            />
          </div>
        </div>
      }
      neck={
        <Neck
          at={isResting() ? [] : places()}
          isChord={hasChords()}
          around={
            following().length > 0 ? following() : (series()[isHeld() ? now() : 0]?.around ?? [])
          }
          state={isPassed() ? "right" : undefined}
        />
      }
      footer={
        <>
          <HandsFree skip={props.assess ? t().cannot : undefined} />
          <Level input={input} gate={listening.loudness().gate} />
        </>
      }
    />
  );
}

const isSame = (a: FittedChord, b: FittedChord) => a.root === b.root && a.chord === b.chord;
const has = (chord: FittedChord | undefined, midi: number) =>
  chord !== undefined &&
  CHORDS[chord.chord].some((up) => pitchClassOf(chord.root + up) === pitchClassOf(midi));

/** The chords of a series, once each. */
const chordsOf = (steps: readonly Step[]): FittedChord[] =>
  steps
    .flatMap(({ shape }) => shape ?? [])
    .filter((shape, i, all) => all.findIndex((each) => isSame(each, shape)) === i);

export function TempoSummary(props: {
  summary: TempoSummaryData;
  onAgain: () => void;
  onBack: () => void;
}) {
  return (
    <main class="setup">
      <h1>{props.summary.runs > 0 ? t().bpm(props.summary.bpm) : t().nothing}</h1>
      <Show when={props.summary.runs > 0}>
        <p>{t().cleanRuns(props.summary.clean, props.summary.runs)}</p>
      </Show>
      <div class="actions">
        <button type="button" class="primary" onClick={() => props.onAgain()}>
          {t().again}
        </button>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
      </div>
    </main>
  );
}
