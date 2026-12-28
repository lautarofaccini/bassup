import { CERTAIN, type HeardNote, soundWasLost, watchPlucks } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import {
  type Answer,
  CHORDS,
  chromaOf,
  degreeName,
  forgiven,
  GESTURE_WAIT,
  type HeardChord,
  type HeardNotes,
  hzToMidi,
  type ItemProgress,
  isOfGesture,
  isOutOfTune,
  isStuck,
  judgeChord,
  judgeRung,
  judgeStep,
  mayBeHarmonic,
  midiToHz,
  type Position,
  pitchClassOf,
  positionsOf,
  recordAnswer,
  type Step,
  silentNotes,
  stringNumber,
} from "@bassup/core";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { sight } from "./camera.ts";
import { type Cue, createCues, speak } from "./cues.ts";
import { Instead, Panel, type PanelState, Stage, Steps, shortName, Where } from "./Exercise.tsx";
import { fingersOf } from "./fingering.ts";
import { HandsFree } from "./HandsFree.tsx";
import { HelpButton } from "./Help.tsx";
import { IconButton } from "./icons.tsx";
import { heardA4, knowNote, noteOf } from "./intonation.ts";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { labelOf, Neck } from "./Neck.tsx";
import { chordTitle, headingOf, noteName, spokenStep, stepName, stepTitle } from "./names.ts";
import { listenOrders } from "./orders.ts";
import { type Past, type Session, startSession } from "./progress.ts";
import {
  createClock,
  createQuestions,
  type Limit,
  type Progress,
  type Result,
} from "./questions.ts";
import { Strip, type Verdict } from "./Strip.tsx";
import { otherFinger, seenAt, wentToString } from "./seen.ts";
import { instrument, settings, t, tuning } from "./settings.ts";
import { listenPicks, listenStrums, type PlayedStrum, SAME_STRUM } from "./strumming.ts";

const REVEAL_AFTER = 8000;
/** A note that was just shown for the first time. */
const REVEAL_NEW_AFTER = 14_000;
const SKIP_AFTER = 8000;
/** To find something from memory in an evaluation, and to go on with the series. */
const ASSESS_FIRST = 12_000;
const ASSESS_NEXT = 8000;
/** Unanswered questions that do not count because the computer lost sound. */
const ASSESS_EXCUSED = 3;
/** Unanswered in silence before an evaluation stops asking. */
const ASSESS_SILENT = 2;
/** Time to read "right" before it asks to mute the string. */
const PRAISE = 700;
/** The same, and to read which interval it was. */
const EAR_PRAISE = 1800;
/** Questions in a row without any sound before it stops asking. */
const WAIT_AFTER = 3;

/** Before an ear exercise plays its notes again, in milliseconds. */
const REPLAY = 1200;
/** A string plucked again before this is still the same answer, in seconds. */
const SAME_PLUCK = 0.25;
/** Two attacks closer than this are one pluck. */
const ONE_PLUCK = 0.1;
const KEPT_ATTACKS = 16;
/** How many notes of a series may be missed before it stops looking for the place. */
const LOOK_AHEAD = 3;
/** The same wrong note so many times in a row: it goes on, whoever is wrong. */
const INSISTS = 3;
/** Time to look at the part that comes next. After it, any note starts it. */
const NEW_PART = 1600;
/** When it is about speed, to see what was wrong before the next question. */
const QUICK_LOOK = 2200;
/** The same after a series with mistakes. */
const SERIES_LOOK = 3000;
/** A note this soon after a question appears was not an answer to it, in seconds. */
const REACTION = 0.4;
/** The finger on its way may sound another note: the right one comes this soon, in ms. */
const PASSING = 200;
/** Quieter than this next to the right note, it is the hand leaving the string. */
const LEAVING = 0.3;
/** Times in a row that a string of a chord does not sound before it is told. */
const SILENCES = 2;
/** The chord before may still ring, and answer a noise with the same, in seconds. */
const CHORD_RINGS = 2;
/** How long the hand takes to go to the next place, in seconds. */
const MOVING = 1.5;

/**
 * Times that the right note in another octave is told. The octave that it goes by may be
 * wrong, so from then on the player is right.
 */
const OCTAVES = 1;

/** The camera needs this long to see where a note was played, in milliseconds. */
const LOOK = 300;
/** Times that the camera may say no to the same question: it can be wrong too. */
const DOUBTS = 2;
/** Until the room is quiet after the voice, in seconds. */
const AFTER_VOICE = 0.3;

/** Answers in a row of the header. */
const TEN = 10;
/** The neck is drawn up to here. */
const LAST_FRET = 12;

type Phase = "part" | "asking" | "revealed" | "missed" | "right" | "paused";

export function Practice(props: {
  exercise: Exercise;
  listening: Listening;
  past: Past;
  /** Finds out whether it is known: it never shows the answer. */
  assess?:
    | {
        readonly title: string;
        readonly onVerdict: (passed: boolean, result: Result) => void;
      }
    | undefined;
  /** Who follows the answers instead of the progress. */
  session?: Session;
  /** It is about speed: a mistake is not asked again. */
  quick?: boolean;
  /** Without a limit it never ends by itself. */
  limit?: Limit | undefined;
  onLimit?: (result: Result) => void;
  onFinish: (result: Result) => void;
}) {
  const { input, loudness } = props.listening;
  const bass = instrument();
  const tuned = tuning();
  const questions = createQuestions(props.exercise, props.past, props.assess ? "never" : "auto");
  const handsOf = fingersOf(props.exercise, questions.steps);
  const clock = createClock();
  const progress = new Map<string, ItemProgress>();
  const session = props.session ?? startSession(props.exercise, props.listening);
  onCleanup(() => session.end());
  const [question, setQuestion] = createSignal(questions.next());
  const [muting, setMuting] = createSignal(false);
  const [phase, setPhase] = createSignal<Phase>("asking");
  const [mistake, setMistake] = createSignal<{
    answer: Answer;
    midi: number;
    /** The note is right, but the camera saw it in another place. */
    place?: Position;
    /** The chord that it sounded like. */
    chord?: HeardChord;
  } | null>(null);
  const [score, setScore] = createSignal({ right: 0, asked: 0 });
  let shownAt = 0;
  let reportThen = input.report();
  /** How far from their pitch the right notes were, in cents, by string. */
  const offsets = new Map<number | null, number[]>();
  const [outOfTune, setOutOfTune] = createSignal<{ string: number | null; isLow: boolean } | null>(
    null,
  );
  /** Pitch chosen by the player as root of the pattern. */
  let root: number | null = null;
  /** The latest right note: it may be heard again while it rings. */
  let ringing: { midi: number; attack: number; place: Position | null } | null = null;
  const plucks = watchPlucks(input, () => loudness().still);
  onCleanup(plucks.stop);
  /** Right notes in another octave, for this question. */
  let octaves = 0;
  /** Nobody is playing: the question stays there, without any hurry. */
  let isWaiting = false;
  /** Notes accepted so far: each one is a flash. */
  const [hits, setHits] = createSignal(0);
  /** What ended the question before, until the hand is in the next place. */
  let accepted: { attack: number; level: number; midi: number } | null = null;
  /** The latest chord that was right. */
  let strummed: { attack: number; chord: HeardChord } | null = null;
  /** The sound of many strings cannot be read here: one note of the chord is enough. */
  let isSimple = false;
  /** A right note waits for the camera. */
  let looking: { settle: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  let doubts = 0;
  /** The note was right, with a finger that is not the comfortable one. */
  const [finger, setFinger] = createSignal<{ seen: number; asked: number } | null>(null);
  /** Strings of a chord that did not sound, and how many times in a row. */
  const silences = new Map<string, number>();
  const [silentString, setSilentString] = createSignal<{ string: number; chord: string } | null>(
    null,
  );
  let fingerTimer: ReturnType<typeof setTimeout> | undefined;
  let recorded = false;
  let heardSomething = false;
  let silent = 0;
  /** Whole questions of an evaluation. */
  const outcomes: boolean[] = [];
  /** Mistakes in the current one. */
  let strikes = 0;
  let excused = 0;
  /** The question before was a mistake only because of the silence. */
  let silentMiss = false;
  /** It already waited for someone to play. */
  let waited = false;
  /** Unanswered in silence: they only count if the player was there. */
  let unheard: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWaiting = () => {};
  let stopVoice = () => {};
  const cues = createCues();
  onCleanup(cues.close);
  /** An ear exercise is playing its notes. */
  const [sounding, setSounding] = createSignal(false);
  /** While the app sounds, the microphone hears it. */
  let deaf = { from: 0, to: 0 };
  const orderOf = listenOrders(tuned);
  /** A wrong note that the detector is not sure of yet. */
  let unsure: { asked: Step; note: HeardNote } | null = null;
  /** When the question, or the part, was seen. */
  let seenSince = 0;
  /** A wrong note that is told in a moment, unless it was only on the way to the right one. */
  let passing: { tell: () => void; timer: ReturnType<typeof setTimeout> } | null = null;
  /** Everything to play in a row, and how each note went. */
  const [part, setPart] = createSignal<readonly Step[]>([]);
  const [verdicts, setVerdicts] = createSignal<ReadonlyMap<number, Verdict>>(new Map());
  /** The parts that were already shown: the next time they come back. */
  const shownParts = new Set<string>();
  const [isOtherPart, setOtherPart] = createSignal(false);
  /** Every pluck since the question was asked, whether its note was heard or not. */
  let attacks: number[] = [];
  /** The latest wrong note, and how many times in a row. */
  let insisted = { midi: 0, times: 0 };
  /** A mistake that may be the start of a gesture. */
  let doubt: { confirm: () => void; timer: ReturnType<typeof setTimeout> } | null = null;

  function cue(name: Cue) {
    if (!settings.sounds) return;
    const now = input.now();
    const seconds = cues.play(name);
    // What a bass plays is heard over them (ADR 0044).
    if (isGuitar) deaf = { from: now, to: now + seconds };
  }

  function settlePassing(isMistake: boolean) {
    if (!passing) return;
    clearTimeout(passing.timer);
    const { tell } = passing;
    passing = null;
    if (isMistake) tell();
  }

  /** The first answer to a note of the series is the one that stays. */
  function mark(asked: Step, verdict: Verdict) {
    const at = part().indexOf(asked);
    if (at < 0 || verdicts().has(at)) return;
    setVerdicts((now) => new Map(now).set(at, verdict));
  }

  function settleDoubt(isMistake: boolean) {
    if (!doubt) return;
    clearTimeout(doubt.timer);
    const { confirm } = doubt;
    doubt = null;
    if (isMistake) confirm();
  }

  /** Where the camera saw the note, when it is not where it was asked. */
  function otherPlace(asked: Step, { attack }: HeardNote, midi: number): Position | null {
    if (asked.string === null) return null;
    const places = positionsOf(bass, tuned, midi);
    const to = places.find(({ string }) => string === asked.string);
    const from = ringing?.midi === midi ? ringing.place : null;
    // It sounds like the note before, so the hand has to go there: here there are no doubts.
    if (from && to && from.string !== to.string) {
      const went = wentToString(ringing?.attack ?? 0, attack, from, to);
      if (went !== null) return went ? null : from;
    }
    if (doubts >= DOUBTS) return null;
    const touch = seenAt(attack, midi);
    return touch && touch.string !== asked.string ? touch : null;
  }

  const needsLook = (asked: Step, midi: number) =>
    sight()?.state() === "ready" &&
    asked.string !== null &&
    positionsOf(bass, tuned, midi).length > 1;

  function settleLook() {
    if (!looking) return;
    clearTimeout(looking.timer);
    const { settle } = looking;
    looking = null;
    settle();
  }

  function later(ms: number, action: () => void) {
    clearTimeout(timer);
    timer = setTimeout(action, ms);
  }

  const isAnswer = (step: Step, midi: number) =>
    judgeStep(bass, tuned, step, midi, root) === "right";
  /** Between two notes, the one that was asked: the string may be out of tune. */
  const midiOf = (hz: number, step = question()) => noteOf(hz, (midi) => isAnswer(step, midi));

  /** Only the first answer to each question counts. */
  function record(
    answer: Answer | "timeout" | "skipped",
    note?: HeardNote | null,
    attack = note?.attack,
  ) {
    if (recorded) return;
    recorded = true;
    // The mistake may be of the computer.
    if (soundWasLost(reportThen, input.report())) return;
    const right = answer === "right";
    const asked = question();
    if (asked.rehearsal) {
      if (!right) questions.miss(asked);
      return;
    }
    const result = {
      // An evaluation does not teach: the practice goes on from where it was.
      step: props.assess ? null : asked.index,
      // Only the result of an evaluation passes an exercise.
      ...((asked.partial || props.assess) && { partial: true }),
      outcome: answer === "right" ? ("correct" as const) : answer,
      played: note ? { midi: midiOf(note.hz), hz: note.hz, clarity: note.clarity } : null,
      responseMs: attack === undefined ? null : Math.round((attack - shownAt) * 1000),
    };
    if (heardSomething) session.attempt(asked, result);
    else unheard.push(() => session.attempt(asked, result));
    const name = stepName(asked);
    progress.set(name, recordAnswer(progress.get(name), right));
    questions.answer(asked, right);
    setScore(({ right: before, asked }) => ({ right: before + (right ? 1 : 0), asked: asked + 1 }));
  }

  const result = (): Result => ({ progress, answers: questions.answers, ms: clock.tick() });

  function isOver(): boolean {
    const { limit } = props;
    if (!limit) return false;
    if (isStuck(questions.answers)) return true;
    const { answers, ms } = result();
    // The time may end during the help: nothing was answered yet.
    if (answers.length === 0 || !questions.atStart()) return false;
    if (limit.early && questions.isDone()) return true;
    return ms >= limit.ms || answers.length >= limit.answers;
  }

  /** A string that rings on would answer the next question by itself. */
  function askOnceMuted(next: Step) {
    stopWaiting();
    stopWaiting = whenStill(props.listening, () => {
      ask(next, input.now());
    });
  }

  function ask(next: Step, since: number) {
    clearTimeout(timer);
    settlePassing(false);
    clock.tick();
    if (next.first) {
      root = null;
      strikes = 0;
      showPart(next);
    }
    setQuestion(next);
    setMistake(null);
    setMuting(false);
    setPhase("asking");
    recorded = next.guided;
    attacks = attacks.slice(-KEPT_ATTACKS);
    insisted = { midi: 0, times: 0 };
    doubts = 0;
    octaves = 0;
    isWaiting = false;
    heardSomething = false;
    stopVoice();
    if (next.prompt === "ear") return playNotes(next, () => begin(next, input.now() + AFTER_VOICE));
    if (!settings.voice || !next.first) return begin(next, since);
    shownAt = Number.POSITIVE_INFINITY;
    stopVoice = speak(spokenStep(next), settings.language, () =>
      begin(next, input.now() + AFTER_VOICE),
    );
  }

  function playNotes(next: Step, done: () => void) {
    const [at] = next.at;
    const target = at ? (tuned.strings[at.string]?.midi ?? 0) + at.fret : 0;
    const from = root ?? target - (next.semitones ?? 0);
    shownAt = Number.POSITIVE_INFINITY;
    setSounding(true);
    const cancel = cues.listen([from, from + (next.semitones ?? 0)], tuned.a4Hz, () => {
      setSounding(false);
      done();
    });
    stopVoice = () => {
      setSounding(false);
      cancel();
    };
  }

  function playAgain(next: Step) {
    const again = setTimeout(() => {
      playNotes(next, () => {
        shownAt = input.now() + AFTER_VOICE;
      });
    }, REPLAY);
    stopVoice();
    stopVoice = () => clearTimeout(again);
  }

  /** From now on the player can answer. */
  function begin(next: Step, since: number) {
    shownAt = since;
    seenSince = input.now();
    reportThen = input.report();
    hurry(next);
  }

  /** From memory there is some time. With the neck in sight, all of it. */
  function hurry(next: Step) {
    if (next.guided) clearTimeout(timer);
    else if (props.assess) later(next.first ? ASSESS_FIRST : ASSESS_NEXT, giveUp);
    else later(questions.isNew(next) ? REVEAL_NEW_AFTER : REVEAL_AFTER, reveal);
  }

  /** Nobody is playing: what was not answered does not count, and nothing else is asked. */
  function waitForPlayer() {
    clearTimeout(timer);
    unheard = [];
    isWaiting = true;
  }

  function askNext() {
    const { assess } = props;
    if (assess) {
      const verdict = judgeRung(outcomes, questions.size, props.exercise.kind);
      if (verdict !== null) return assess.onVerdict(verdict, result());
    } else if (isOver()) return props.onLimit?.(result());
    const next = questions.next();
    if (isNewPart(next)) presentPart(next);
    else start(next);
  }

  /** What has to be played in a row. It stays there until the player starts. */
  function presentPart(next: Step) {
    clearTimeout(timer);
    root = null;
    showPart(next);
    const places = JSON.stringify(part().map(({ at }) => at));
    setOtherPart(!shownParts.has(places));
    if (next.guided) shownParts.add(places);
    setQuestion(next);
    setMistake(null);
    setMuting(false);
    recorded = next.guided;
    setPhase("part");
    seenSince = input.now();
    // The voice has to say it first.
    if (settings.voice) later(NEW_PART, () => start(next));
  }

  /**
   * Another series starts: it looks like the one before, so it has to be told. A chord already
   * says its name.
   */
  /** What is asked by ear goes at its own pace. */
  const isByEar = (part: readonly Step[]) => part.some(({ prompt }) => prompt === "ear");
  const isNewPart = (step: Step) =>
    !props.assess &&
    step.first &&
    !step.last &&
    !step.rings &&
    step.prompt !== "strum" &&
    !isByEar(partOf(step));

  function showPart(next: Step) {
    const part = next.last || next.rings ? [] : partOf(next);
    setPart(isByEar(part) ? [] : part);
    setVerdicts(new Map());
  }

  const partOf = (from: Step): readonly Step[] => {
    const part = [from, ...questions.ahead()];
    return part.slice(0, part.findIndex(({ last }) => last) + 1);
  };

  function start(next: Step) {
    // A strum is heard over what rings.
    if (next.prompt === "strum" && !settings.voice) {
      return ask(next, strummed ? strummed.attack + SAME_STRUM : input.now());
    }
    // What the app plays or says needs silent strings.
    if (!accepted || next.prompt === "ear" || settings.voice) return askOnceMuted(next);
    ask(next, accepted.attack + SAME_PLUCK);
  }

  /** The question of an evaluation went wrong: on to another one. */
  function miss() {
    outcomes.push(false);
    questions.skipSeries();
    stopVoice();
    setPhase("missed");
    later(EAR_PRAISE, askNext);
  }

  function strike(asked: Step) {
    if (!props.assess || asked.guided || soundWasLost(reportThen, input.report())) return;
    strikes++;
    if (strikes > forgiven(questions.size)) miss();
  }

  function giveUp() {
    settleDoubt(true);
    if (phase() === "missed") return;
    silent = heardSomething ? 0 : silent + 1;
    if (silent >= ASSESS_SILENT && !waited) {
      // Maybe nobody is playing: neither of them counts.
      waited = true;
      silent = 0;
      if (silentMiss) outcomes.pop();
      silentMiss = false;
      return waitForPlayer();
    }
    record("timeout");
    silentMiss = false;
    if (soundWasLost(reportThen, input.report()) && excused < ASSESS_EXCUSED) {
      excused++;
      questions.skipSeries();
      return askNext();
    }
    silentMiss = !heardSomething;
    miss();
  }

  function pause() {
    accepted = null;
    clearTimeout(timer);
    stopWaiting();
    stopVoice();
    unheard = [];
    setPhase("paused");
  }

  /** Only the hand of the player pauses and goes on: what sounds may be a talk. */
  function toggle() {
    if (phase() === "paused") ask(question(), input.now());
    else pause();
  }
  onToggle(toggle, () => phase() === "paused");

  function skip() {
    if (phase() === "part") return start(question());
    heardSomething = true;
    record("skipped");
    cue("pause");
    if (props.assess) miss();
    else askNext();
  }

  function reveal() {
    silent = heardSomething ? 0 : silent + 1;
    if (silent >= WAIT_AFTER) return waitForPlayer();
    settleDoubt(true);
    record("timeout");
    showAnswer();
  }

  /** The answer does not wait for this: it is said during the next question. */
  function lookAtFinger(step: Step, { attack }: HeardNote) {
    clearTimeout(fingerTimer);
    setFinger(null);
    const asked = handsOf(step)?.left;
    if (!asked || props.assess) return;
    fingerTimer = setTimeout(() => {
      const seen = otherFinger(attack, step.at[0], asked);
      setFinger(seen && { seen, asked });
    }, LOOK);
  }

  function accept(asked: Step, note: HeardNote, midi: number) {
    settleDoubt(true);
    if (phase() === "missed") return;
    settlePassing(false);
    stopVoice();
    record("right", note);
    mark(asked, true);
    // Also when it is not the one it had: that one was heard an octave away.
    if (asked.semitones !== null) root = midi - asked.semitones;
    const places = positionsOf(bass, tuned, midi);
    ringing = {
      midi,
      attack: note.attack,
      place: places.find(({ string }) => string === asked.string) ?? null,
    };
    lookAtFinger(asked, note);
    setHits((now) => now + 1);
    knowNote(note.hz, midi);
    const latest = offsets.get(asked.string) ?? [];
    latest.push(100 * (hzToMidi(note.hz, tuned.a4Hz) - midi));
    offsets.set(asked.string, latest.slice(-4));
    const off = [...offsets].find(([, cents]) => isOutOfTune(cents));
    setOutOfTune(off ? { string: off[0], isLow: (off[1][0] ?? 0) < 0 } : null);
    if (!asked.last) return ask(questions.next(), note.attack);
    outcomes.push(true);
    setMistake(null);
    setPhase("right");
    accepted = asked.prompt === "ear" || settings.voice ? null : { ...note, midi };
    cue(accepted ? "next" : "right");
    const look = hasMistakes() ? SERIES_LOOK : PRAISE;
    later(asked.prompt === "ear" ? EAR_PRAISE : look, () => {
      askNext();
      setMuting(phase() === "right");
    });
  }

  function acceptChord(chord: HeardChord, attack: number) {
    settleDoubt(true);
    stopVoice();
    record("right", null, attack);
    strummed = { attack, chord };
    accepted = null;
    outcomes.push(true);
    setHits((now) => now + 1);
    setMistake(null);
    setPhase("right");
    cue("right");
    later(PRAISE, askNext);
  }

  /** Told from the second time: once may be a mistake of the app. */
  function lookForSilence(asked: Step, notes: HeardNotes) {
    const { at, shape } = asked;
    if (!shape) return;
    const chord = chordTitle(shape.root, shape.chord);
    const midis = at.map(({ string, fret }) => (tuned.strings[string]?.midi ?? 0) + fret);
    const silent = new Set(silentNotes(notes, midis).map((i) => at[i]?.string));
    // Each finger of each chord fails for its own reasons: other chords do not count.
    const times = (string: number) => silences.get(`${chord}:${string}`) ?? 0;
    for (const { string } of at) {
      silences.set(`${chord}:${string}`, silent.has(string) ? times(string) + 1 : 0);
    }
    const again = at.find(({ string }) => times(string) >= SILENCES);
    setSilentString(again ? { string: again.string, chord } : null);
  }

  /** All the strings of a chord at once. */
  function hearStrum({ attack, sound, notes }: PlayedStrum) {
    const asked = question();
    if (!asked.shape || attack <= shownAt) return;
    if (attack >= deaf.from && attack <= deaf.to) return;
    if (phase() !== "asking" && phase() !== "revealed") return;
    if (!sound) {
      isSimple = true;
      return;
    }
    const chroma = chromaOf(sound.samples, sound.sampleRate, heardA4());
    const verdict = judgeChord(chroma, asked.shape);
    if (!verdict) return;
    // Many strums in a row are not an order.
    orderOf(-1, attack);
    played();
    const { heard } = verdict;
    if (verdict.right) {
      if (notes) lookForSilence(asked, notes);
      return acceptChord(asked.shape, attack);
    }
    const before = strummed;
    if (
      before &&
      attack < before.attack + CHORD_RINGS &&
      heard.root === before.chord.root &&
      heard.chord === before.chord.chord
    ) {
      return;
    }
    setMistake({ answer: "wrong_note", midi: heard.root, chord: heard });
    record("wrong_note", null, attack);
    strike(asked);
  }
  listenStrums(input, () => question().prompt === "strum", hearStrum);

  /**
   * What was picked on a guitar, also while other strings ring. It takes longer than the
   * detector, which is only believed when the note is right.
   */
  function hearPick(attack: number, midi: number | undefined) {
    if (attack <= shownAt) return;
    if (attack >= deaf.from && attack <= deaf.to) return;
    if (phase() !== "asking" && phase() !== "revealed") return;
    if (midi === undefined) {
      isSimple = true;
      return;
    }
    // What the detector hears in a chord may look like an order: here only a pick is.
    if (question().rings && orderOf(midi, attack)) {
      settleDoubt(false);
      return skip();
    }
    if (isOld(midi, attack)) return;
    const isMoving = accepted && attack < accepted.attack + MOVING;
    if (isMoving && judgeStep(bass, tuned, question(), midi, root) !== "right") return;
    played();
    consider(
      { attack, confirmed: input.now(), hz: midiToHz(midi, tuned.a4Hz), level: 0, clarity: 1 },
      midi,
    );
  }
  const isGuitar = settings.instrument === "guitar";
  listenPicks(input, () => isGuitar && question().prompt !== "strum", hearPick);

  /** The answer before, that is heard again and does not answer this question. */
  function isOld(midi: number, attack: number, level?: number): boolean {
    if (midi !== ringing?.midi) return false;
    // The camera and the detector do not agree on much more than this.
    if (attack < ringing.attack + SAME_PLUCK) return true;
    if (level !== undefined && !plucks.isPluck(attack, level)) return true;
    // Plucked twice, in the middle of a series that goes on with another note.
    return !question().first && pitchClassOf(midi) !== question().pitchClass;
  }

  /** Somebody is there. */
  function played() {
    heardSomething = true;
    silent = 0;
    if (isWaiting) {
      isWaiting = false;
      hurry(question());
    }
    for (const save of unheard) save();
    unheard = [];
  }

  /**
   * Who missed a note goes on playing, and so does the series: this note is one of those that
   * come next, and there was a pluck for each one in between. What was not heard is not a mistake.
   */
  function followOn(note: HeardNote): boolean {
    const plucks = attacks.filter(
      (at, i) =>
        at > shownAt &&
        at < note.attack - ONE_PLUCK &&
        at - (attacks[i - 1] ?? Number.NEGATIVE_INFINITY) > ONE_PLUCK,
    );
    const coming = questions.ahead().slice(0, Math.min(LOOK_AHEAD, plucks.length));
    const found = coming.findIndex((step) => isAnswer(step, midiOf(note.hz, step)));
    if (found < 0) return false;
    settleDoubt(true);
    for (let i = 0; i <= found; i++) ask(questions.next(), plucks.at(i - found - 1) ?? shownAt);
    played();
    consider(note, midiOf(note.hz));
    return true;
  }

  /** Of a series from memory: with help, they were corrected right there. */
  const mistakes = () => [...verdicts().values()].filter((each) => each !== true).length;
  const hasMistakes = () => !question().guided && !props.assess && mistakes() > 0;

  /** The player is sure of that note: waiting for another one only blocks them. */
  function giveIn(asked: Step, { attack }: HeardNote) {
    settleDoubt(true);
    questions.miss(asked);
    if (!asked.guided) return showAnswer();
    accepted = null;
    if (asked.last) askNext();
    else ask(questions.next(), attack);
  }

  function showAnswer() {
    accepted = null;
    setPhase("revealed");
    later(SKIP_AFTER, askNext);
  }

  function consider(note: HeardNote, midi: number) {
    const asked = question();
    const answer = judgeStep(bass, tuned, asked, midi, root);
    if (answer === "right") {
      if (!needsLook(asked, midi)) return accept(asked, note, midi);
      const settle = () => {
        if (question() !== asked || phase() === "paused") return;
        const place = otherPlace(asked, note, midi);
        if (!place) return accept(asked, note, midi);
        doubts++;
        setMistake({ answer: "right", midi, place });
      };
      looking = { settle, timer: setTimeout(settleLook, LOOK) };
    } else if (answer === "wrong_octave" && octaves >= OCTAVES) {
      if (plucks.isPluck(note.attack, note.level)) accept(asked, note, midi);
    } else if (isGuitar || !mayBeHarmonic(bass, tuned, asked, midi)) {
      if (!isGuitar && note.clarity < CERTAIN) {
        unsure = { asked, note };
        return;
      }
      settlePassing(true);
      if (question() !== asked) return;
      const tell = () => tellMistake(asked, answer, note, midi);
      passing = { tell, timer: setTimeout(() => settlePassing(true), PASSING) };
    }
  }

  function tellMistake(asked: Step, answer: Answer, note: HeardNote, midi: number) {
    if (question() !== asked || (phase() !== "asking" && phase() !== "revealed")) return;
    if (answer === "wrong_octave") octaves++;
    if (answer === "wrong_note") mark(asked, shortName(noteName(midi)));
    insisted = { midi, times: midi === insisted.midi ? insisted.times + 1 : 1 };
    setMistake({ answer, midi });
    if (asked.prompt === "ear" && !props.assess) playAgain(asked);
    const confirm = () => {
      record(answer, note);
      strike(asked);
      if (!props.quick || question() !== asked) return;
      accepted = null;
      setPhase("missed");
      later(QUICK_LOOK, askNext);
    };
    if (!settings.bassControl || !isOfGesture(tuned, midi)) confirm();
    else doubt ??= { confirm, timer: setTimeout(() => settleDoubt(true), 1000 * GESTURE_WAIT) };
    if (!props.assess && !props.quick && insisted.times >= INSISTS) giveIn(asked, note);
  }

  onCleanup(input.onAttack((attack) => attacks.push(attack)));
  onCleanup(
    input.onCertain((hz) => {
      const last = unsure;
      unsure = null;
      if (!last || last.asked !== question()) return;
      if (phase() !== "asking" && phase() !== "revealed") return;
      const midi = midiOf(hz);
      if (isOld(midi, last.note.attack, last.note.level)) return;
      consider({ ...last.note, hz, clarity: 1 }, midi);
    }),
  );
  onCleanup(
    input.onNote((note) => {
      unsure = null;
      // The string may still be ringing from the previous answer.
      settleLook();
      if (phase() === "paused" || note.attack <= shownAt) return;
      let midi = midiOf(note.hz);
      const isDeaf = note.attack >= deaf.from && note.attack <= deaf.to;
      // The cue over a string that rings looks like the same note again, never like another.
      if (isDeaf && (!accepted || midi === accepted.midi)) return;
      if (accepted && note.attack < accepted.attack + MOVING) {
        if (note.attack < accepted.attack + SAME_PLUCK) return;
        if (note.level < LEAVING * accepted.level) return;
      }
      if (question().rings && !isSimple) return;
      // Before anything else: an order may start in the middle of the praise.
      if (orderOf(midi, note.attack)) {
        settleDoubt(false);
        return skip();
      }
      if (phase() === "missed") return;
      // Nobody reads that fast: it goes with the question before.
      const isEarly = question().first && note.attack < seenSince + REACTION;
      if (phase() === "asking" && isEarly && !isAnswer(question(), midi)) return;
      const { shape } = question();
      if (shape) {
        const isOfChord = CHORDS[shape.chord].some(
          (semitones) => pitchClassOf(shape.root + semitones) === pitchClassOf(midi),
        );
        if (isSimple && isOfChord && phase() !== "right") acceptChord(shape, note.attack);
        return;
      }
      const wasRight = phase() === "right";
      if (wasRight) {
        if (!accepted || isOld(midi, note.attack, note.level)) return;
        // Whoever knows what comes next does not wait to read it.
        askNext();
      }
      const wasPart = phase() === "part";
      if (wasPart) {
        midi = midiOf(note.hz);
        if (isOld(midi, note.attack, note.level)) return;
        const isSeen = note.attack > seenSince + NEW_PART / 1000;
        if (!isSeen && !isAnswer(question(), midi)) return;
        if (settings.voice) start(question());
        else ask(question(), Math.min(seenSince, note.attack - 0.01));
        // It was seen for long enough.
        seenSince = 0;
      }
      if (wasRight) {
        midi = midiOf(note.hz);
        if (phase() !== "asking" || note.attack <= shownAt || !isAnswer(question(), midi)) return;
      }
      if (isOld(midi, note.attack, note.level)) return;
      if (doubt && !isOfGesture(tuned, midi)) settleDoubt(true);
      if (!isAnswer(question(), midi) && followOn(note)) return;
      played();
      const isDoubtful = isGuitar && !isSimple;
      if (isDoubtful && !isAnswer(question(), midi)) return;
      consider(note, midi);
    }),
  );
  onCleanup(() => {
    clearTimeout(looking?.timer);
    clearTimeout(fingerTimer);
    settlePassing(false);
    settleDoubt(true);
    clearTimeout(timer);
    stopVoice();
    stopWaiting();
  });
  if (isNewPart(question())) presentPart(question());
  else ask(question(), input.now());

  const shown = () => phase() !== "paused" && (question().guided || phase() === "revealed");
  const solved = () =>
    phase() === "right" ||
    phase() === "revealed" ||
    // There is no other chance: this is where it was.
    (phase() === "missed" && props.quick === true);
  /** The left hand would tell where it is. */
  const hands = () => {
    const fingers = phase() === "paused" ? undefined : handsOf(question());
    const isSeen = shown() || solved();
    return (
      fingers && {
        ...fingers,
        left: isSeen ? fingers.left : null,
        chord: isSeen ? fingers.chord : undefined,
      }
    );
  };
  const state = (): PanelState => {
    if (phase() === "paused" || phase() === "part") return "calm";
    if (phase() === "right") return "right";
    return mistake() || phase() === "missed" ? "wrong" : "ask";
  };
  /** With the answer in sight, the finger that goes there. */
  const places = () =>
    shown() || solved()
      ? question().at.map((place, i) => ({
          ...place,
          label: labelOf(place.fret, question().shape?.fingers[i] ?? hands()?.left),
          finger: question().shape?.fingers[i],
        }))
      : [];
  /** Where the wrong note is, on the string that was asked. */
  const playedAt = (): Position | undefined => {
    const wrong = mistake();
    if (!wrong || state() !== "wrong") return undefined;
    if (wrong.place) return wrong.place;
    const { string } = question();
    if (string === null) return undefined;
    const fret = wrong.midi - (tuned.strings[string]?.midi ?? 0);
    return fret >= 0 && fret <= LAST_FRET ? { string, fret } : undefined;
  };
  /** Place of the question in the series. */
  const place = () => (part().length > 1 ? part().indexOf(question()) : -1);
  const heading = () => {
    if (phase() === "part") {
      if (!question().guided) return t().fromMemory;
      if (question().rehearsal) return t().allTogether;
      return isOtherPart() ? t().newPart : t().onceMore;
    }
    if (phase() === "right" && hasMistakes()) {
      return t().notesRight(part().length - mistakes(), part().length);
    }
    return headingOf(question(), solved() || shown(), sounding());
  };
  const aroundNow = () => {
    if (!question().guided || phase() === "paused") return [];
    // Only what has to be played now: the rest of the shape comes later.
    if (part().length === 0) return question().around;
    return part().flatMap((step) =>
      step.at.map((at) => ({ ...at, label: labelOf(at.fret, handsOf(step)?.left) })),
    );
  };
  const playedName = ({ midi, chord }: { midi: number; chord?: HeardChord }) =>
    chord ? chordTitle(chord.root, chord.chord) : noteName(midi);
  /** What was played instead, to see it at a glance. */
  const instead = () => {
    const wrong = mistake();
    if (state() !== "wrong" || !wrong || wrong.answer !== "wrong_note") return null;
    const isTold = question().prompt === "note" || shown();
    const { shape } = question();
    if (shape) return { played: playedName(wrong), asked: chordTitle(shape.root, shape.chord) };
    return { played: playedName(wrong), asked: isTold ? noteName(question().pitchClass) : null };
  };
  const quiet = () => {
    const wrong = mistake();
    if (phase() === "right") return t().answers.right;
    if (["paused", "part", "missed", "revealed"].includes(phase())) return undefined;
    if (wrong) {
      return wrong.answer === "wrong_note"
        ? `${t().answers.wrong_note}. ${t().played(playedName(wrong))}.`
        : undefined;
    }
    return undefined;
  };
  /** How far the right note is, without telling where. */
  const away = () => {
    const wrong = mistake();
    if (!wrong || wrong.chord || wrong.answer !== "wrong_note" || props.assess) return undefined;
    const frets = pitchClassOf(question().pitchClass - wrong.midi + 6) - 6;
    return frets === 0 ? undefined : t().fretsAway(frets);
  };
  const note = () => {
    const wrong = mistake();
    if (phase() === "paused") return t().pausedHint;
    if (phase() === "part") return t().startPart;
    if (phase() === "missed") return props.quick ? away() : t().another;
    const other = finger();
    if (other && !wrong && phase() !== "revealed") return t().otherFinger(other.seen, other.asked);
    const silence = silentString();
    if (silence && !wrong && phase() !== "revealed") {
      return t().silentString(stringNumber(tuned, silence.string), silence.chord);
    }
    if (phase() === "right") return muting() ? t().mute : undefined;
    if (phase() === "revealed") return t().reveal;
    if (wrong?.place) {
      return t().otherPlace(
        stringNumber(tuned, wrong.place.string),
        wrong.place.fret,
        stringNumber(tuned, question().string ?? 0),
      );
    }
    if (wrong) return wrong.answer === "wrong_note" ? away() : t().answers[wrong.answer];
    if (place() >= 0) {
      const isDegree = question().prompt === "degree" && !question().guided;
      const now = t().noteOf(place() + 1, part().length);
      return isDegree && !question().rehearsal
        ? `${t().degreeOf(degreeName(question().semitones ?? 0))} · ${now}`
        : now;
    }
    if (question().guided) return t().guided;
    return question().prompt === "ear" ? undefined : t().fromMemory;
  };
  const tuningText = () => {
    const off = outOfTune();
    if (!off) return undefined;
    if (off.string === null) return t().outOfTune;
    const number = stringNumber(tuned, off.string);
    return off.isLow ? t().lowString(number) : t().highString(number);
  };
  /** The latest answers, by tens. */
  const latest = () => {
    const { asked } = score();
    return questions.answers.slice(TEN * Math.floor(Math.max(0, asked - 1) / TEN), asked);
  };
  return (
    <>
      <Show when={hits()} keyed>
        <div class="flash" aria-hidden="true" />
      </Show>
      <Stage
        class={`practice ${phase()} ${mistake() ? "mistake" : ""}`}
        left={
          <Show
            when={props.assess}
            fallback={
              <Steps label={t().score(score().right, score().asked)} total={TEN} done={latest()} />
            }
          >
            {(now) => <span>{now().title}</span>}
          </Show>
        }
        buttons={
          <>
            <Show
              when={props.assess}
              fallback={
                <>
                  <HelpButton exercise={props.exercise} onOpen={pause} />
                  <IconButton icon="skip" label={t().skipPart} onClick={skip} />
                </>
              }
            >
              <button type="button" disabled={phase() !== "asking"} onClick={skip}>
                {t().dontKnow}
              </button>
            </Show>
            <IconButton
              icon={phase() === "paused" ? "start" : "pause"}
              label={phase() === "paused" ? t().resume : t().pause}
              onClick={toggle}
            />
            <IconButton icon="close" label={t().stop} onClick={() => props.onFinish(result())} />
          </>
        }
        panel={
          <Panel
            state={state()}
            text={phase() === "paused" ? t().paused : heading()}
            icon={phase() === "paused" ? "pause" : undefined}
            quiet={quiet()}
            note={note()}
          >
            {instead() ? (
              <Instead played={instead()?.played ?? ""} asked={instead()?.asked ?? null} />
            ) : null}
          </Panel>
        }
        side={
          <div class="side">
            {/* A new element for each question: it arrives again. */}
            <Show when={question()} keyed>
              {(asked) => (
                <Where
                  title={phase() === "paused" ? "\u00a0" : stepTitle(asked, solved())}
                  string={
                    phase() === "paused"
                      ? null
                      : (asked.string ??
                        (!asked.shape && (shown() || solved()) ? asked.at[0]?.string : null))
                  }
                  hands={hands()}
                />
              )}
            </Show>
            <Show when={part().length > 1 && phase() !== "paused"}>
              <Strip
                notes={part()}
                active={phase() === "right" ? -1 : place()}
                verdicts={verdicts()}
              />
            </Show>
          </div>
        }
        neck={
          <Neck
            at={places()}
            string={phase() === "paused" ? null : question().string}
            around={aroundNow()}
            isChord={question().shape !== null}
            played={playedAt()}
            state={phase() === "right" ? "right" : undefined}
          />
        }
        footer={
          <>
            <Show
              when={tuningText() ?? (loudness().noisy ? t().loud : undefined)}
              fallback={<HandsFree skip={props.assess ? t().dontKnow : undefined} />}
            >
              {(text) => <p class="error">{text()}</p>}
            </Show>
            <Level input={input} gate={loudness().gate} />
          </>
        }
      />
    </>
  );
}

export function Summary(props: { progress: Progress; onAgain: () => void; onBack: () => void }) {
  const items = () => [...props.progress.entries()];
  const sum = (field: "asked" | "right") =>
    items().reduce((total, [, item]) => total + item[field], 0);
  const hardest = () =>
    items()
      .filter(([, item]) => item.right < item.asked)
      .sort(([, a], [, b]) => b.weight - a.weight)
      .slice(0, 6)
      .map(([name, item]) => `${name} (${item.right}/${item.asked})`);
  return (
    <main class="setup">
      <h1>{sum("asked") > 0 ? t().score(sum("right"), sum("asked")) : t().nothing}</h1>
      <Show when={sum("asked") > 0}>
        <Show when={hardest().length > 0} fallback={<p>{t().noMistakes}</p>}>
          <h2>{t().hardest}</h2>
          <ul>
            <For each={hardest()}>{(text) => <li>{text}</li>}</For>
          </ul>
        </Show>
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
