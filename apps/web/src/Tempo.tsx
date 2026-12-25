import { type HeardNote, soundWasLost } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  CALM,
  CHORDS,
  exerciseSteps,
  FASTEST_BPM,
  type FittedChord,
  gridOf,
  hearStrums,
  hzToMidi,
  isOnTime,
  judgeTempo,
  nextTempo,
  pitchClassOf,
  QUICK,
  SLOWEST_BPM,
  type Step,
  seriesOf,
  TEMPO_TRIES,
  type TempoResult,
  tempoAfter,
} from "@bassup/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { createCues } from "./cues.ts";
import {
  Coming,
  Count,
  Instead,
  Panel,
  type PanelState,
  Stage,
  Steps,
  Where,
} from "./Exercise.tsx";
import { fingersOf } from "./fingering.ts";
import { HandsFree } from "./HandsFree.tsx";
import { HelpButton } from "./Help.tsx";
import { Icon, IconButton } from "./icons.tsx";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { labelOf, Neck } from "./Neck.tsx";
import { chordTitle, noteName, stepTitle } from "./names.ts";
import { listenOrders } from "./orders.ts";
import { isExperienced } from "./plan.ts";
import { type Past, startSession } from "./progress.ts";
import { createClock, type Limit, type Result } from "./questions.ts";
import { Series, seriesHeading, seriesHint } from "./Series.tsx";
import { FINGER_STAYS, otherFinger, seenAt } from "./seen.ts";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";
import { chordSounds, hearAgain, listenPlay } from "./strumming.ts";
import { TempoChoice } from "./TempoChoice.tsx";
import { Timeline } from "./Timeline.tsx";

const COUNT_IN = 4;
/** Seconds to get the hands ready before the count. */
const LEAD = 0.4;
/** Before the first beat, for who comes in early, in seconds. */
const EARLY = 0.15;
/** Stands for a chord that is none of the series. */
const NO_CHORD = 11;
/** After the last beat, for the latest note to arrive. */
const LAST_NOTE = 0.8;
/** Time to read the result. */
const RESULT = 4000;
/** The same when there is nothing to fix. */
const PRAISE = 2200;
/** A mistake is told for this many beats, if the right note does not come before. */
const TOLD_BEATS = 2;
/** Runs without a sound before it waits for the player. */
const SILENT_RUNS = 2;
/** Series that an evaluation repeats because the computer lost sound. */
const EXCUSED = 4;
/** Failed tries before it goes on to the next series. */
const TRIES = 3;
/** Faster or slower than this from start to end is worth telling: in ms, and of each note. */
const DRIFT = 100;
const DRIFT_PART = 0.2;

/** Of each note of the example, against the space that it has. */
const EXAMPLE_LENGTH = 0.8;
/** To look at the hands between two notes of the example, in seconds. */
const EXAMPLE_SPACING = 0.8;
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
  onFinish: (summary: TempoSummaryData, result: Result) => void;
}) {
  const { exercise, listening, past } = props;
  const { input } = listening;
  const tuned = tuning();
  const { bpm: firstBpm, notesPerBeat } = exercise.tempo ?? { bpm: 60, notesPerBeat: 1 };
  const all = seriesOf(exerciseSteps(exercise, instrument(), tuned, neckOptions(exercise)));
  const handsOf = fingersOf(exercise, all.flat());
  const session = startSession(exercise, listening);
  onCleanup(() => session.end());
  const clock = createClock();
  const answers: boolean[] = [];
  const outcome = (): Result => ({ progress: new Map(), answers, ms: clock.tick() });
  const cues = createCues();
  onCleanup(cues.close);
  const orderOf = listenOrders(tuned);

  const pace = isExperienced() ? QUICK : CALM;
  const [level, setLevel] = createSignal(
    props.assess ? { bpm: props.assess.bpm, streak: 0 } : tempoAfter(firstBpm, past.runs, pace),
  );
  const [index, setIndex] = createSignal(past.runs.length % Math.max(1, all.length));
  const series = () => all[index()] ?? [];
  const grid = () => gridOf(series(), 4 * notesPerBeat);
  const [phase, setPhase] = createSignal<Phase>("ready");
  /** Place of the example, with its fractions. */
  const [elapsed, setElapsed] = createSignal(0);
  /** Beat of the count or place of the series that is on now. */
  const [current, setCurrent] = createSignal(0);
  const [result, setResult] = createSignal<TempoResult | null>(null);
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
  /** Those with a finger that is not the comfortable one. */
  const [fingers, setFingers] = createSignal(0);
  /** Who never played it sees first how it goes. */
  let isShown = Boolean(props.assess) || past.passed || past.runs.length > 0;
  let played: { attack: number; midi: number }[] = [];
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

  /** With rests, the example keeps the tempo: they are what it shows. */
  const exampleSpacing = () => {
    const spacing = 60 / level().bpm / notesPerBeat;
    return grid().includes(null) ? spacing : Math.max(spacing, EXAMPLE_SPACING);
  };

  /** Plays the series once, to know how it goes. */
  function showExample() {
    halt();
    setResult(null);
    setWrong(null);
    const spacing = exampleSpacing();
    const steps = series();
    const slots = steps.map(({ slot }, i) => slot ?? i);
    const places = grid().length;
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
        return midi === null ? [] : [{ at: at * spacing, length: EXAMPLE_LENGTH * spacing, midi }];
      }),
      tuned.a4Hz,
      LEAD,
    );
    for (let i = 0; i < places; i += notesPerBeat) cues.click(LEAD + i * spacing, "count");
    const start = cues.now() + LEAD;
    const follow = () => {
      const at = (cues.now() - start) / spacing;
      setElapsed(at);
      setCurrent(Math.min(places, Math.floor(at)));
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
    const before = input.report();
    played = [];
    attacks = [];
    for (let i = 0; i < COUNT_IN; i++) {
      cues.click(LEAD + i * beat, i === 0 ? "accent" : "count");
    }
    if (settings.metronome) {
      for (let at = first; at <= end + 0.001; at += beat) cues.click(at - start + LEAD, "beat");
    }
    setCurrent(-1);
    setPhase("count");

    const follow = () => {
      const now = input.now();
      if (now < first) setCurrent(Math.floor((now - start) / beat));
      else {
        setPhase("run");
        const passed = (now - first) / spacing;
        nearest = Math.min(places - 1, Math.round(passed));
        setCurrent(Math.min(places - 1, Math.floor(passed)));
        if (now > toldUntil) setWrong(null);
      }
      if (now < end + LAST_NOTE) frame = requestAnimationFrame(follow);
      else if (chords.length === 0 && settings.instrument === "bass") finish(played);
      else if (chords.length === 0) {
        const isRight = (attack: number, midi: number) =>
          asked.some(
            ({ at, pitchClass }) =>
              pitchClass === pitchClassOf(midi) && Math.abs(at - attack) < spacing,
          );
        void hearAgain(input, [first - EARLY, end + LAST_NOTE], attacks, played, isRight).then(
          finish,
        );
      } else void hearChords(chords, asked, first - EARLY, end + LAST_NOTE).then(finish);
    };
    const finish = (heard: readonly { attack: number; midi: number }[]) => {
      // It was paused while the sound was read.
      if (phase() !== "run") return;
      const run = judgeTempo(asked, heard, spacing);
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
      judge(run, bpm);
    };
    follow();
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
      return hearStrums(samples, sampleRate, tuned.a4Hz, chords, plucks).map(({ at, chord }) => ({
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
    if (!props.assess) return false;
    return isOnTime(run) || excused++ >= EXCUSED;
  }

  function judge(run: TempoResult, bpm: number) {
    if (run.right === 0 && run.extra === 0) {
      silent++;
      return silent >= SILENT_RUNS ? yours() : prepare();
    }
    silent = 0;
    session.run({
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
    if (settings.sounds) deafUntil = input.now() + cues.play(isGood(run) ? "right" : "wrong");
    tries = run.clean ? 0 : tries + 1;
    timer = setTimeout(
      () => {
        const { limit, assess } = props;
        const { ms } = outcome();
        if (assess && (isOnTime(run) || answers.length >= TEMPO_TRIES)) {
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

  /** Tells a note that is not one of those around this moment. */
  function check(midi: number) {
    // While others ring the detector is not sure: it is heard again at the end.
    if (series()[0]?.shape || isHeld()) return;
    const at = now();
    const near = series().slice(Math.max(0, at - 1), at + 2);
    if (near.some(({ pitchClass }) => pitchClass === pitchClassOf(midi))) {
      setWrong(null);
      setHit(nearest);
      return;
    }
    const asked = series()[at];
    if (!asked) return;
    mistake = { played: noteName(midi), asked: noteName(asked.pitchClass) };
    toldUntil = input.now() + (TOLD_BEATS * 60) / level().bpm;
    setHit(null);
    setWrong(mistake);
  }

  function change(by: number) {
    setLevel(({ bpm }) => ({
      bpm: Math.min(FASTEST_BPM, Math.max(SLOWEST_BPM, bpm + by)),
      streak: 0,
    }));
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
      const midi = Math.round(hzToMidi(note.hz, tuned.a4Hz));
      played.push({ attack: note.attack, midi });
      if (note.attack < deafUntil) return;
      if (phase() === "yours") return prepare();
      if (phase() === "paused" || phase() === "example") return;
      // During a series, quick repeated notes may be the exercise.
      const isAsked = series().some(({ pitchClass, shape }) =>
        shape ? has(shape, midi) : pitchClass === pitchClassOf(midi),
      );
      if (!(phase() === "run" && isAsked) && orderOf(midi, note.attack)) skip();
      else if (phase() === "run") check(midi);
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
  /** The notes of the example, as long as they sound. */
  const lanes = () =>
    series().flatMap(({ at, slot, shape }, i) =>
      (shape ? at : at.slice(0, 1)).map(({ string, fret }) => ({
        at: slot ?? i,
        length: EXAMPLE_LENGTH,
        string,
        label: String(fret),
      })),
    );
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
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    if (phase() === "yours") return t().yourTurnHint;
    if (phase() === "ready") return t().mute;
    if (phase() === "example") return t().example;
    const run = result();
    if (!run) return wrong() ? undefined : (seriesHint(series()) ?? nextChord());
    const parts = [];
    if (mistake && run.right < run.notes.length) {
      parts.push(t().playedInstead(mistake.played, mistake.asked));
    }
    const drift = Math.max(DRIFT, (DRIFT_PART * 60_000) / level().bpm / notesPerBeat);
    if (run.right > 2 && run.driftMs > drift) parts.push(t().drags);
    if (run.right > 2 && run.driftMs < -drift) parts.push(t().rushes);
    if (!isGood(run) && run.extra > 0) {
      parts.push(hasChords() ? t().extraStrums(run.extra) : t().extraNotes(run.extra));
    }
    if (other() > 0) parts.push(t().otherStrings(other()));
    if (fingers() > 0) parts.push(t().otherFingers(fingers()));
    return parts.join(" · ");
  };

  return (
    <Stage
      class={`tempo ${phase()} ${isPassed() ? "right" : ""} ${isGood(result()) === false || wrong() ? "mistake" : ""}`}
      left={
        <Show
          when={props.assess}
          fallback={
            <>
              <TempoChoice text={t().bpm(level().bpm)} by={5} onChange={change} />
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
              {now().title} · {t().bpm(level().bpm)}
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
              <Show when={phase() === "count"} fallback={feedback()}>
                <Show when={isNew()}>
                  <b class="changed">{t().noteChanges}</b>
                </Show>
                <Count beats={COUNT_IN} now={current()} />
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
          <Show
            when={phase() === "example"}
            fallback={
              <Series
                steps={series()}
                grid={grid()}
                notesPerBeat={notesPerBeat}
                active={isMoving() ? current() : null}
                result={result()}
                fingers={series().map((step) => handsOf(step)?.right ?? null)}
              />
            }
          >
            <Timeline
              notes={lanes()}
              total={grid().length}
              now={Math.min(grid().length, Math.max(0, elapsed()))}
              beat={notesPerBeat}
            />
          </Show>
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
