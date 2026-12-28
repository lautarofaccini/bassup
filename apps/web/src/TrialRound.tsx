import { encodeWav } from "@bassup/audio";
import { hzToMidi } from "@bassup/core";
import { createEffect, createSignal, Match, onCleanup, Show, Switch, untrack } from "solid-js";
import { sight } from "./camera.ts";
import { speak } from "./cues.ts";
import { type Film, startFilm } from "./film.ts";
import { HandsFree } from "./HandsFree.tsx";
import { readingTime } from "./Help.tsx";
import { IconButton } from "./icons.tsx";
import { noteOf } from "./intonation.ts";
import { CameraWait, Jam } from "./Jam.tsx";
import { TEST_SECONDS } from "./lengths.ts";
import { type Listening, whenStill } from "./listen.ts";
import { stepName } from "./names.ts";
import { listenOrders } from "./orders.ts";
import { Practice } from "./Practice.tsx";
import { type Pace, type Pass, type PassResult, passes } from "./passes.ts";
import { BUILD } from "./platform.ts";
import { NO_PAST, type Session } from "./progress.ts";
import type { Result } from "./questions.ts";
import {
  JAM_TEST_SECONDS,
  jamToTest,
  mistakeOf,
  paceName,
  pacesOf,
  sectionName,
  type TestItem,
  tempoOf,
} from "./rounds.ts";
import { SongRun } from "./SongRun.tsx";
import { watchScreen } from "./screen-log.ts";
import { settings, t, tuning } from "./settings.ts";
import { Tempo } from "./Tempo.tsx";
import { TrialPart } from "./TrialPart.tsx";
import { type Take, writeTab } from "./take.ts";
import { Whole, wholeSeries } from "./Whole.tsx";

/** Time to read what comes next, in milliseconds. */
const INTRO = 3000;
/** What was played before has this long to end, in seconds. */
const LAST_NOTE = 2;
/** Of a questions exercise: enough to know whether it hears well. */
const ANSWERS = 6;
const LONGEST_MS = 90_000;
/** A pass that went wrong is played once more. */
const TAKES = 2;
/** Who ends an improvisation before this part of its time wants to leave. */
const WHOLE = 0.7;
/** The neck is in sight for this long before it starts, in milliseconds. */
const STEADY = 1200;
/** Of the oldest sound that is kept, some may be gone already, in seconds. */
const MARGIN = 5;

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/** One thing after another, slow and fast. What is played is kept with its sound and film. */
export function TrialRound(props: {
  items: readonly TestItem[];
  listening: Listening;
  onFinish: () => void;
}) {
  const { items, listening } = props;
  const { input, loudness } = listening;
  const queue = items.flatMap((item) => pacesOf(item).map((pace) => ({ item, pace })));
  const [place, setPlace] = createSignal({ index: 0, take: 1 });
  const now = () => queue[place().index] as { item: TestItem; pace: Pace };
  const [stage, setStage] = createSignal<"camera" | "intro" | "playing" | "saving">("camera");
  const [left, setLeft] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  let isGone = false;
  let cancel = () => {};
  let endFilm: (() => Promise<Film | null>) | null = null;
  /** What the live detector heard. */
  let heard: { at: number; pitch: number; level: number }[] = [];
  let attacks: number[] = [];
  let screen: ReturnType<typeof watchScreen> | null = null;
  onCleanup(() => {
    isGone = true;
    screen?.stop();
    cancel();
    void endFilm?.();
  });
  const orderOf = listenOrders(tuning());
  onCleanup(
    input.onNote(({ attack, hz, level }) => {
      const pitch = hzToMidi(hz, tuning().a4Hz);
      heard.push({ at: attack, pitch, level });
      if (stage() === "intro" && orderOf(noteOf(hz), attack)) skip();
    }),
  );
  onCleanup(input.onAttack((attack) => attacks.push(attack)));

  // The camera first: what it did not see is lost.
  createEffect(() => {
    if (stage() !== "camera") return;
    const state = sight()?.state();
    if (!settings.filmsTests || state === "failed") return introduce();
    if (state !== "ready") return;
    const timer = setTimeout(introduce, STEADY);
    onCleanup(() => clearTimeout(timer));
  });

  /** Films from now on. What was filmed until now is not needed. */
  function film() {
    void endFilm?.();
    endFilm = null;
    const stream = sight()?.video.srcObject;
    if (!(stream instanceof MediaStream)) return;
    try {
      endFilm = startFilm(stream, input.stream, input.now);
    } catch (error) {
      console.warn(error); // The sound is enough.
    }
  }

  function introduce() {
    cancel();
    setStage("intro");
    const { item, pace } = now();
    const text = pace === "wrong" ? mistakeOf(item) : undefined;
    const time = INTRO + (text ? readingTime({ es: text, en: text }) : 0);
    const stopVoice = settings.voice
      ? speak([item.name, text ?? hint()].join(". "), settings.language, () => {})
      : () => {};
    const from = performance.now();
    const timer = setInterval(() => {
      const rest = time - (performance.now() - from);
      setLeft(Math.max(0, Math.ceil(rest / 1000)));
      if (rest <= 0) begin();
    }, 100);
    setLeft(Math.ceil(time / 1000));
    cancel = () => {
      clearInterval(timer);
      stopVoice();
    };
  }

  /** The strings have to be still. */
  function begin() {
    cancel();
    setLeft(0);
    cancel = whenStill(
      listening,
      () => {
        heard = [];
        attacks = [];
        screen?.stop();
        screen = watchScreen(input.now);
        // An improvisation films itself.
        if (now().item.kind !== "jam") film();
        setStage("playing");
      },
      LAST_NOTE,
    );
  }

  function go(index: number, take = 1) {
    if (isGone) return;
    if (index >= queue.length) return props.onFinish();
    setPlace({ index, take });
    introduce();
  }

  /** On to the next thing, whatever the tempo. */
  function skip() {
    cancel();
    const { item } = now();
    const next = queue.findIndex((each, i) => i > place().index && each.item !== item);
    go(next < 0 ? queue.length : next);
  }

  async function keep(result: PassResult, ownFilm?: Film | null, leaves = false) {
    screen?.stop();
    const seen = screen?.seen ?? [];
    setStage("saving");
    const { item, pace } = now();
    const { index, take } = place();
    const ending = endFilm?.();
    endFilm = null;
    const from = Math.max(result.from, input.now() - TEST_SECONDS + MARGIN);
    const [sound, filmed] = await Promise.all([
      input.sound(from, result.to).catch(() => null),
      ownFilm === undefined ? ending : ownFilm,
    ]);
    const { noise } = listening;
    const { right, all, extra, clean, detail } = result;
    const frames = sight()?.frames(from) ?? [];
    const idOf = (each: number) =>
      [settings.profileId, settings.instrument, item.id, pace, each].join("/");
    const pass: Pass = {
      id: idOf(take),
      profileId: settings.profileId,
      at: Date.now(),
      instrument: settings.instrument,
      tuning: settings.tuningId,
      item: item.id,
      kind: item.kind,
      pace,
      bpm: tempoOf(item, pace),
      take,
      right,
      all,
      extra,
      clean,
      detail: {
        ...detail,
        /** Second, pitch and level. */
        live: heard
          .filter(({ at }) => at >= from)
          .map(({ at, pitch, level }) => [round(at - from, 3), round(pitch, 2), round(level, 3)]),
        /** Second and what the screen said, before it started too. */
        screen: seen.map(({ at, text }) => [round(at - from, 2), text]),
        attacks: attacks.filter((at) => at >= from).map((at) => round(at - from, 3)),
        build: BUILD,
        gate: round(loudness().gate, 4),
        noise: round(noise.noise, 5),
        ...input.report(),
        camera: sight()?.state() ?? null,
        withHand: `${frames.filter(({ hands }) => hands.length > 0).length}/${frames.length}`,
      },
      sound: sound && new Blob([encodeWav(sound.samples, sound.sampleRate)], { type: "audio/wav" }),
      film: filmed?.blob ?? null,
      filmLead: filmed ? from - filmed.from : 0,
      disputed: false,
    };
    try {
      // What was played another day at this tempo is replaced.
      if (take === 1) await passes.remove(idOf(TAKES));
      await passes.save(pass).catch(() => passes.save({ ...pass, film: null }));
      setFailed(false);
    } catch (error) {
      console.error(error);
      setFailed(true);
    }
    if (leaves) return go(queue.length);
    const isSeries = pass.kind === "song" || (pass.kind === "exercise" && pass.bpm !== null);
    const again = isSeries && pace !== "wrong" && !clean && take < TAKES;
    if (again) go(index, take + 1);
    else go(index + 1);
  }

  /** Writes the tablature, to compare it with the sound. */
  async function keepTake(take: Take | null, from: number) {
    const leaves = input.now() - from < WHOLE * JAM_TEST_SECONDS;
    if (!take) return leaves ? props.onFinish() : skip();
    setStage("saving");
    const to = from + take.samples.length / take.sampleRate;
    const { notes, delay } = await writeTab(take).catch((error) => {
      console.error(error);
      return { notes: [], delay: 0 };
    });
    if (isGone) return;
    const { length } = notes;
    const detail = { lead: round(take.lead, 3), delay: round(delay, 3), notes };
    const filmed = take.film && { ...take.film, from: from + take.film.from };
    await keep(
      { from, to, right: length, all: length, extra: 0, clean: true, detail },
      filmed,
      leaves,
    );
  }

  /** Follows the questions of an exercise without adding them to the progress. */
  function watchAnswers() {
    const from = input.now();
    const answers: unknown[][] = [];
    const session: Session = {
      attempt: (asked, { outcome, played, responseMs }) =>
        answers.push([
          round(input.now() - from, 2),
          stepName(asked),
          outcome,
          played?.midi ?? null,
          responseMs,
        ]),
      run() {},
      end() {},
    };
    const finish = (result: Result) => {
      const right = result.answers.filter(Boolean).length;
      const all = result.answers.length;
      const clean = all > 0 && right === all;
      void keep({ from, to: input.now(), right, all, extra: 0, clean, detail: { answers } });
    };
    return { session, finish };
  }

  /** At full speed a series is not stopped to correct it. */
  const isWhole = () => {
    const { item, pace } = now();
    return pace === "fast" && item.kind === "exercise" && wholeSeries(item.exercise).length > 0;
  };
  const hint = () => {
    const { item, pace } = now();
    if (item.kind === "jam") return t().jamTestHint;
    if (tempoOf(item, pace) !== null || pace === "once") return "";
    if (pace !== "fast") return t().playSlow;
    return isWhole() ? t().playWhole : t().playFast;
  };
  const text = () => (now().pace === "wrong" ? mistakeOf(now().item) : hint());
  const title = () => paceName(now().item, now().pace, tempoOf(now().item, now().pace));
  const count = () => t().step(items.indexOf(now().item) + 1, items.length);
  const onStop = () => props.onFinish();

  const play = () => {
    const { item, pace } = now();
    const tempo = tempoOf(item, pace);
    const onPass = (result: PassResult) => void keep(result);
    if (item.kind === "part") {
      return <TrialPart part={item.part} {...{ listening, onPass, onStop }} onSkip={skip} />;
    }
    if (item.kind === "jam") {
      const from = input.now();
      return (
        <Jam
          plan={jamToTest(tempo ?? 0)}
          listening={listening}
          seconds={JAM_TEST_SECONDS}
          onFinish={(take) => void keepTake(take, from)}
        />
      );
    }
    if (item.kind === "song") {
      const song = { ...item.song, speed: tempo ?? item.song.speed };
      return (
        <SongRun
          {...{ song, listening }}
          test={{ onStart: film, onPass, onSkip: skip }}
          onFinish={onStop}
        />
      );
    }
    const { exercise } = item;
    if (tempo !== null) {
      const shows = pace === "slow" && place().take === 1;
      return (
        <Tempo
          {...{ exercise, listening }}
          past={NO_PAST}
          test={{ title: title(), bpm: tempo, shows, onStart: film, onPass, onSkip: skip }}
          onFinish={onStop}
        />
      );
    }
    if (isWhole()) {
      return (
        <Whole
          {...{ exercise, listening, onPass }}
          title={title()}
          onStart={film}
          onSkip={skip}
          onFinish={onStop}
        />
      );
    }
    const { session, finish } = watchAnswers();
    return (
      <Practice
        {...{ exercise, listening, session }}
        quick={pace === "fast"}
        past={{ ...NO_PAST, passed: pace === "fast", isEvaluated: true }}
        limit={{ ms: LONGEST_MS, answers: ANSWERS, early: false }}
        onLimit={finish}
        onFinish={onStop}
      />
    );
  };

  return (
    <Switch
      fallback={
        <main class="stage poster">
          <header>
            <span>
              {sectionName(now().item.section)} · {count()}
            </span>
            <div class="buttons">
              <Show when={stage() === "intro"}>
                <IconButton icon="skip" label={t().skipPart} onClick={skip} />
              </Show>
              <IconButton icon="close" label={t().stop} onClick={onStop} />
            </div>
          </header>
          <section class="prompt" aria-live="polite">
            <p class="string-name">{title() || "\u00a0"}</p>
            <h1 class="small">{now().item.name}</h1>
            <p class="lesson">{text()}</p>
            <Show when={stage() === "intro"} fallback={<p class="feedback">{t().savingPass}</p>}>
              <p class="feedback">{left() > 0 ? t().startsIn(left()) : t().mute}</p>
              <button type="button" onClick={begin}>
                {t().start}
              </button>
            </Show>
            <Show when={failed()}>
              <p class="error">{t().noRoom}</p>
            </Show>
          </section>
          <footer>
            <HandsFree />
          </footer>
        </main>
      }
    >
      <Match when={stage() === "camera"}>
        <CameraWait onStart={introduce} onStop={onStop} />
      </Match>
      <Match when={stage() === "playing"}>{untrack(play)}</Match>
    </Switch>
  );
}
