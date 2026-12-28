import type { HeardNote } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  bestTry,
  exerciseSteps,
  isStepNote,
  judgeWhole,
  type LiveNote,
  type Step,
  seriesOf,
  silenceAfter,
} from "@bassup/core";
import { createSignal, onCleanup } from "solid-js";
import { createCues } from "./cues.ts";
import { hearDoubts } from "./doubts.ts";
import { Panel, type PanelState, Stage, shortName, Where } from "./Exercise.tsx";
import { fingersOf } from "./fingering.ts";
import { HandsFree } from "./HandsFree.tsx";
import { IconButton } from "./icons.tsx";
import { knowNote, noteOf } from "./intonation.ts";
import { Level } from "./Level.tsx";
import type { Listening } from "./listen.ts";
import { labelOf, Neck } from "./Neck.tsx";
import { noteName, stepName, stepTitle } from "./names.ts";
import { listenOrders } from "./orders.ts";
import type { PassResult } from "./passes.ts";
import { Series } from "./Series.tsx";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";

/** The example lasts about this long, with notes neither too quick nor too slow, in seconds. */
const EXAMPLE = 9;
const [QUICKEST, SLOWEST] = [0.28, 0.6];
/** Of each note of the example, against the space that it has. */
const LENGTH = 0.85;
const LEAD = 0.5;
/** The microphone hears the end of the example this late, in seconds. */
const ECHO = 0.5;
/** Kept before the first pluck, and after the last one, in seconds. */
const BEFORE = 0.4;
const AFTER = 0.9;
/** Fewer plucks than this were not a try. */
const A_TRY = 3;
/** Of its notes, those that have to be played before the last one ends it. */
const ALMOST = 0.8;
/** The longest one, in seconds. */
const LONGEST = 120;
/** Time to read the result. */
const RESULT = 6000;
/** Columns of the notes, by lines of eight. */
const PER_BEAT = 4;
/** Between two notes that follow each other, how far a note may be of its place. */
const NEARBY = 0.75;

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** Shorter than this it says nothing about speed: other series follow, from other roots. */
const FEWEST = 8;
const OTHER_ROOT = 5;

/** What has an order and is played one note at a time. */
export function wholeSeries(exercise: Exercise): readonly Step[] {
  if (exercise.tempo || exercise.kind === "ear" || exercise.kind === "theory") return [];
  const steps = exerciseSteps(exercise, instrument(), tuning(), neckOptions(exercise));
  const all = seriesOf(steps).filter((series) => series.length > 1);
  if (all.some((series) => series.some(({ shape }) => shape))) return [];
  const jump = all.length % OTHER_ROOT === 0 ? 1 : OTHER_ROOT;
  const whole: Step[] = [];
  for (let i = 0; i < all.length && whole.length < FEWEST; i++) {
    whole.push(...(all[(i * jump) % all.length] ?? []));
  }
  return whole;
}

/**
 * A whole series at the speed of the player, without a metronome. Nothing stops it: what was
 * wrong is told at the end (ADR 0046).
 */
export function Whole(props: {
  exercise: Exercise;
  title: string;
  listening: Listening;
  /** What is played from now on counts. */
  onStart: () => void;
  onPass: (result: PassResult) => void;
  onSkip: () => void;
  onFinish: () => void;
}) {
  const { exercise, listening } = props;
  const { input } = listening;
  const tuned = tuning();
  const steps = wholeSeries(exercise);
  const handsOf = fingersOf(exercise, steps);
  const cues = createCues();
  onCleanup(cues.close);
  const orderOf = listenOrders(tuned);
  const [phase, setPhase] = createSignal<"example" | "yours" | "run" | "reading" | "result">(
    "example",
  );
  /** The note of the example, or the one that comes next. */
  const [current, setCurrent] = createSignal(0);
  const [result, setResult] = createSignal<{
    readonly notes: readonly { right: boolean; lateMs: null; played: string | null }[];
    readonly right: number;
    readonly extra: number;
    readonly perSecond: number;
  } | null>(null);
  let played: (LiveNote & { hz: number })[] = [];
  let attacks: number[] = [];
  let deafUntil = 0;
  /** It got to the last note: nothing that sounds after it makes it longer. */
  let isOver = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;

  const isAsked = (midi: number) => steps.some((step) => isStepNote(step, midi));
  const pitchOf = ({ at: [place], midi }: Step): number | null => {
    const open = place && tuned.strings[place.string];
    return midi ?? (open ? open.midi + place.fret : null);
  };

  function halt() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    cues.silence();
  }
  onCleanup(halt);

  function showExample() {
    halt();
    setResult(null);
    setPhase("example");
    const spacing = Math.min(SLOWEST, Math.max(QUICKEST, EXAMPLE / steps.length));
    cues.strum(
      steps.flatMap((step, i) => {
        const midi = pitchOf(step);
        return midi === null ? [] : [{ at: i * spacing, length: LENGTH * spacing, midi }];
      }),
      tuned.a4Hz,
      LEAD,
    );
    const start = cues.now() + LEAD;
    const follow = () => {
      const at = Math.floor((cues.now() - start) / spacing);
      if (at >= steps.length) return yours();
      setCurrent(Math.max(0, at));
      frame = requestAnimationFrame(follow);
    };
    follow();
  }

  function yours() {
    halt();
    played = [];
    attacks = [];
    isOver = false;
    deafUntil = input.now() + ECHO;
    setCurrent(0);
    setResult(null);
    setPhase("yours");
    props.onStart();
  }

  /** It ends after a silence, or a moment after its last note. */
  function wait(seconds: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void finish(), 1000 * seconds);
  }

  function pluck(attack: number) {
    if (phase() === "yours" && attack > deafUntil) setPhase("run");
    if (phase() !== "run") return;
    if (isOver) return;
    attacks.push(attack);
    wait(attack - (attacks[0] ?? attack) > LONGEST ? 0 : silenceAfter(attacks));
  }
  onCleanup(input.onAttack(pluck));
  onCleanup(
    input.onNote((note: HeardNote) => {
      const midi = noteOf(note.hz, isAsked);
      if (phase() === "yours" || phase() === "run") {
        if (!(phase() === "run" && isAsked(midi)) && orderOf(midi, note.attack)) {
          return props.onSkip();
        }
      }
      if (phase() !== "run" || note.attack < (attacks[0] ?? 0)) return;
      played.push({ attack: note.attack, midi, hz: note.hz });
      const { reached, heard, right } = judgeWhole(steps, played);
      setCurrent(Math.min(steps.length - 1, reached));
      const answered = heard.lastIndexOf(played.length - 1);
      if (right[answered]) knowNote(note.hz, midi);
      const isEnd = reached === steps.length && right.at(-1) === true;
      if (!isEnd || isOver || played.length < ALMOST * steps.length) return;
      isOver = true;
      wait(AFTER);
    }),
  );

  /** When each step was played, or should have been. */
  function timesOf(heard: readonly (number | null)[], notes: readonly LiveNote[]): number[] {
    const known = heard.flatMap((note, step) => {
      const at = note === null ? undefined : notes[note]?.attack;
      return at === undefined ? [] : [{ step, at }];
    });
    return heard.map((_, step) => {
      const before = known.findLast((each) => each.step <= step);
      const after = known.find((each) => each.step >= step);
      if (!before || !after) return (before ?? after)?.at ?? 0;
      if (before.step === after.step) return before.at;
      const part = (step - before.step) / (after.step - before.step);
      return before.at + part * (after.at - before.at);
    });
  }

  async function finish() {
    halt();
    const [first, last] = [attacks[0], attacks.at(-1)];
    if (first === undefined || last === undefined || attacks.length < A_TRY) return yours();
    setPhase("reading");
    const span = [first - BEFORE, last + AFTER] as const;
    // By now it is known how the instrument is tuned.
    const all = played.map((note) => ({ ...note, midi: noteOf(note.hz, isAsked) }));
    // Who started again is judged by the best time.
    const tried = bestTry(steps, all);
    const live = all.slice(...tried);
    const [from, to] = [live[0]?.attack ?? first, live.at(-1)?.attack ?? last];
    const sounding = [
      tried[0] > 0 ? from - BEFORE : span[0],
      tried[1] < all.length ? to + BEFORE : span[1],
    ] as const;
    const before = judgeWhole(steps, live);
    const times = timesOf(before.heard, live);
    const near = nearOf(times);
    const isRight = (attack: number, midi: number) =>
      steps.some((step, i) => isStepNote(step, midi) && Math.abs((times[i] ?? 0) - attack) <= near);
    const lost = times.filter((_, i) => !before.right[i]);
    const others = live.flatMap(({ attack }, i) => (before.heard.includes(i) ? [] : [attack]));
    const isBass = settings.instrument === "bass";
    const notes = isBass
      ? await hearDoubts(input, sounding, live, [...lost, ...others], isRight)
      : live;
    if (phase() !== "reading") return;
    const { heard, right, extra } = judgeWhole(steps, notes);
    const [start, end] = [notes[0]?.attack ?? first, notes.at(-1)?.attack ?? last];
    const judged = steps.map((_, i) => {
      const note = heard[i];
      const other = right[i] || note == null ? undefined : notes[note];
      return {
        right: right[i] === true,
        lateMs: null,
        played: other ? noteName(other.midi) : null,
      };
    });
    const count = right.filter(Boolean).length;
    const perSecond = end > start ? (steps.length - 1) / (end - start) : 0;
    setResult({ notes: judged, right: count, extra, perSecond });
    setPhase("result");
    if (settings.sounds && isPerfect()) cues.play("right");
    const at = (seconds: number) => round(seconds - span[0], 3);
    const pass: PassResult = {
      from: span[0],
      to: span[1],
      right: count,
      all: steps.length,
      extra,
      clean: isPerfect(),
      detail: {
        whole: true,
        /** Second, name, whether it was right and what was heard instead. */
        asked: steps.map((step, i) => [
          at(times[i] ?? 0),
          stepName(step),
          right[i],
          judged[i]?.played,
        ]),
        heard: notes.map(({ attack, midi }) => [at(attack), midi]),
        perSecond: round(perSecond, 2),
      },
    };
    timer = setTimeout(() => props.onPass(pass), RESULT);
  }
  /** How far from its place a note may be heard again. */
  function nearOf(times: readonly number[]): number {
    const all = (times.at(-1) ?? 0) - (times[0] ?? 0);
    return (NEARBY * all) / Math.max(1, times.length - 1) + 0.1;
  }
  showExample();

  const step = () => steps[current()];
  const isPlaying = () => phase() !== "result" && phase() !== "reading";
  const isPerfect = () => result()?.right === steps.length && result()?.extra === 0;
  const state = (): PanelState => {
    if (result()) return isPerfect() ? "right" : "wrong";
    return phase() === "example" || phase() === "reading" ? "calm" : "ask";
  };
  const heading = () => {
    const run = result();
    if (run) return isPerfect() ? t().clean : t().notesRight(run.right, steps.length);
    return noteName(step()?.pitchClass ?? 0);
  };
  const feedback = () => {
    const run = result();
    if (phase() === "example") return t().example;
    if (phase() === "yours") return `${t().yourTurn}. ${t().playWholeHint}`;
    if (phase() === "run") return t().goOn;
    if (!run) return t().recognizing;
    const unheard = run.notes.filter(({ right, played }) => !right && !played).length;
    const missed = run.notes.findIndex(({ played }) => played !== null);
    const [other, asked] = [run.notes[missed]?.played, steps[missed]];
    const parts = [t().notesPerSecond(run.perSecond.toLocaleString(settings.language, SPEED))];
    if (other && asked) {
      parts.push(t().noteInstead(missed + 1, shortName(other), noteName(asked.pitchClass)));
    }
    if (unheard > 0) parts.push(t().notesUnheard(unheard));
    if (run.extra > 0) parts.push(t().extraNotes(run.extra));
    return parts.join(" · ");
  };
  return (
    <Stage
      class={`tempo ${phase()}`}
      left={<span>{props.title}</span>}
      buttons={
        <>
          <IconButton icon="eye" label={t().seeExample} onClick={showExample} />
          <IconButton icon="skip" label={t().skipPart} onClick={() => props.onSkip()} />
          <IconButton icon="close" label={t().stop} onClick={() => props.onFinish()} />
        </>
      }
      panel={<Panel state={state()} text={heading()} note={feedback()} live={phase() !== "run"} />}
      side={
        <div class="side">
          <Where
            title={step() ? stepTitle(step() as Step) : ""}
            string={isPlaying() ? step()?.at[0]?.string : null}
            hands={isPlaying() ? handsOf(step()) : undefined}
          />
          <Series
            steps={steps}
            grid={steps.map((_, i) => i)}
            notesPerBeat={PER_BEAT}
            active={isPlaying() ? current() : null}
            result={result()}
            under={(note) => {
              const each = result()?.notes[note];
              return each?.right ? "✓" : each?.played ? shortName(each.played) : "–";
            }}
          />
        </div>
      }
      neck={
        <Neck
          at={(isPlaying() ? (step()?.at ?? []) : []).map((place) => ({
            ...place,
            label: labelOf(place.fret, step()?.finger ?? handsOf(step())?.left),
          }))}
          around={phase() === "yours" ? steps.flatMap(({ at }) => at) : []}
          state={isPerfect() ? "right" : undefined}
        />
      }
      footer={
        <>
          <HandsFree />
          <Level input={input} gate={listening.loudness().gate} />
        </>
      }
    />
  );
}

const SPEED = { maximumFractionDigits: 1 };
