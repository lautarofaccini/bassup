import type { AudioInput } from "@bassup/audio";
import type { DisciplineInfo, Exercise, Lesson, Trial } from "@bassup/content";
import { songOfTab } from "@bassup/core";
import { createSignal, lazy, Match, onCleanup, Show, Switch } from "solid-js";
import { AmpTest, TEST_SECONDS, type TestResult, TestSummary } from "./AmpTest.tsx";
import { createBack, leaving } from "./back.ts";
import { Calibration } from "./Calibration.tsx";
import { sight, useCamera } from "./camera.ts";
import type { Clip } from "./clips.ts";
import { Follow } from "./Follow.tsx";
import { LessonScreen, newLesson } from "./Help.tsx";
import { Free, Home } from "./Home.tsx";
import { Improvise } from "./Improvise.tsx";
import { Jam } from "./Jam.tsx";
import { JAM_SECONDS, type JamPlan, planJam } from "./jam.ts";
import { Levels } from "./Levels.tsx";
import { keepAwake, type Listening, openTuner, startListening } from "./listen.ts";
import { Practice, Summary } from "./Practice.tsx";
import { ProgressScreen } from "./ProgressScreen.tsx";
import { keepProgress, loadPast, type Past, saveProfileSettings } from "./progress.ts";
import type { Progress } from "./questions.ts";
import { Session, type SessionPlan, SessionSummary, type SessionSummaryData } from "./Session.tsx";
import { Setup } from "./Setup.tsx";
import { SightView } from "./SightView.tsx";
import { saveSettings, settings, t } from "./settings.ts";
import { type KeptSong, newSong, type SongPlace, songs } from "./songs.ts";
import { TakeScreen } from "./TakeScreen.tsx";
import { Tempo, TempoSummary, type TempoSummaryData } from "./Tempo.tsx";
import { TRIAL_SECONDS, type TrialReport, TrialRun, TrialSummary, Trials } from "./Trials.tsx";
import { Tuner } from "./Tuner.tsx";
import type { Take } from "./take.ts";

const songScreens = () => import("./songScreens.ts");
const Songs = lazy(async () => ({ default: (await songScreens()).Songs }));
const SongScreen = lazy(async () => ({ default: (await songScreens()).SongScreen }));
const SongRun = lazy(async () => ({ default: (await songScreens()).SongRun }));

/** What the player asked for. */
type Request =
  | { kind: "free"; exercise: Exercise }
  | { kind: "session"; plan: SessionPlan }
  | { kind: "trial"; trial: Trial }
  | { kind: "ampTest" }
  | { kind: "jam"; plan: JamPlan }
  | { kind: "song"; song: KeptSong };

/** How much sound to keep for a report. */
const SECONDS = {
  free: 0,
  session: 0,
  ampTest: TEST_SECONDS,
  trial: TRIAL_SECONDS,
  jam: JAM_SECONDS,
  song: 0,
};

type Screen =
  /** `retry` is what the microphone did not allow. */
  | { at: "home"; error: string | null; retry: Request | null }
  | {
      at:
        | "opening"
        | "quiet"
        | "progress"
        | "levels"
        | "free"
        | "settings"
        | "trials"
        | "improvise"
        | "songs";
    }
  | { at: "jam"; plan: JamPlan; listening: Listening }
  | { at: "take"; source: { take: Take } | { clip: Clip } }
  | { at: "song"; song: KeptSong }
  | { at: "songRun"; song: KeptSong; listening: Listening }
  | { at: "trial"; trial: Trial; listening: Listening }
  | { at: "trialSummary"; report: TrialReport }
  | { at: "playing"; heard: number; input: AudioInput; gate: number; request: Request }
  | { at: "lesson"; lesson: Lesson; request: Request }
  | { at: "follow"; exercise: Exercise; past: Past }
  | { at: "session"; plan: SessionPlan; listening: Listening | null }
  | { at: "sessionSummary"; summary: SessionSummaryData }
  | { at: "tuner"; input: AudioInput }
  | { at: "practice"; exercise: Exercise; listening: Listening; past: Past }
  | { at: "tempo"; exercise: Exercise; listening: Listening; past: Past }
  | { at: "tempoSummary"; exercise: Exercise; summary: TempoSummaryData }
  | { at: "test"; listening: Listening }
  | { at: "summary"; exercise: Exercise; progress: Progress }
  | { at: "testSummary"; result: TestResult };

/** Where "back" goes. What is not here goes home. */
const PARENT: Partial<Record<Screen["at"], "free" | "trials" | "improvise" | "songs">> = {
  lesson: "free",
  follow: "free",
  practice: "free",
  tempo: "free",
  summary: "free",
  tempoSummary: "free",
  trial: "trials",
  trialSummary: "trials",
  test: "trials",
  testSummary: "trials",
  jam: "improvise",
  take: "improvise",
  song: "songs",
  songRun: "songs",
};
/** An exercise only needs what the camera saw a moment ago. */
const CAMERA_SECONDS = 20;
/** Leaving these by mistake would lose what was played. */
const PLAYING = new Set<Screen["at"]>([
  "session",
  "follow",
  "practice",
  "tempo",
  "trial",
  "trialSummary",
  "test",
  "testSummary",
  "jam",
  "take",
  "songRun",
]);

export function App() {
  saveSettings();
  saveProfileSettings();
  const [screen, setScreen] = createSignal<Screen>({ at: "home", error: null, retry: null });
  let stop = () => {};
  onCleanup(() => stop());
  const expectBack = createBack(() => {
    goBack();
    return screen().at !== "home";
  });

  function change(next: Screen) {
    setScreen(next);
    expectBack(next.at === "home" ? 0 : PLAYING.has(next.at) ? 2 : 1);
  }
  function show(next: Screen) {
    stop();
    stop = () => {};
    change(next);
    window.scrollTo(0, 0);
  }
  function goBack() {
    const parent = PARENT[screen().at];
    if (parent) show({ at: parent });
    else home();
  }
  const home = (error: string | null = null, retry: Request | null = null) =>
    show({ at: "home", error, retry });

  /** The app cannot find a level without hearing it. */
  const canFollow = (request: Request) =>
    request.kind === "free" || (request.kind === "session" && request.plan.kind === "daily");

  async function follow(request: Request) {
    show({ at: "opening" });
    stop = keepAwake();
    if (request.kind === "session") {
      change({ at: "session", plan: request.plan, listening: null });
    } else if (request.kind === "free") {
      const { exercise } = request;
      const past = await loadPast(exercise);
      change({ at: "follow", exercise, past });
    }
  }

  async function start(request: Request, again = false) {
    if (!settings.listens && canFollow(request)) return follow(request);
    show({ at: "opening" });
    const sleep = keepAwake();
    /** The player went on without the microphone. */
    let left = false;
    let closeCamera = () => {};
    const go = (next: Screen) => {
      if (!left) change(next);
    };
    try {
      const listening = await startListening(
        {
          recordSeconds: SECONDS[request.kind],
          fixed: request.kind === "ampTest",
          again: again || request.kind === "trial",
        },
        {
          onOpen(input) {
            // It starts with the first beat.
            if (request.kind === "jam") input.record(false);
            stop = () => {
              left = true;
              sleep();
              closeCamera();
              void input.close();
            };
            input.onLost(() => home(t().errors.lost, request));
          },
          onQuiet: () => go({ at: "quiet" }),
          onPlay: (heard, input, gate) => go({ at: "playing", heard, input, gate, request }),
          onUnheard: () => {
            if (!left) void start(request, true);
          },
        },
      );
      if (left) return;
      if (request.kind === "free" || request.kind === "session") {
        closeCamera = useCamera(() => listening.input.now(), CAMERA_SECONDS);
      }
      if (request.kind === "jam") {
        closeCamera = useCamera(() => listening.input.now(), JAM_SECONDS, 2);
        return go({ at: "jam", plan: request.plan, listening });
      }
      if (request.kind === "song") return go({ at: "songRun", song: request.song, listening });
      if (request.kind === "ampTest") return go({ at: "test", listening });
      if (request.kind === "trial") return go({ at: "trial", trial: request.trial, listening });
      if (request.kind === "session") return go({ at: "session", plan: request.plan, listening });
      const { exercise } = request;
      const past = await loadPast(exercise);
      go({ at: exercise.tempo ? "tempo" : "practice", exercise, listening, past });
    } catch (error) {
      sleep();
      fail(error, request);
    }
  }

  function fail(error: unknown, retry: Request | null = null) {
    home(t().errors[(error as Error).name] ?? t().unknownError, retry);
    console.error(error);
  }

  const heardNothing = () => home(t().nothingPlayed);

  async function tune() {
    show({ at: "opening" });
    const sleep = keepAwake();
    try {
      const input = await openTuner();
      stop = () => {
        sleep();
        void input.close();
      };
      input.onLost(() => home(t().errors.lost));
      change({ at: "tuner", input });
    } catch (error) {
      sleep();
      fail(error);
    }
  }

  /** The current screen, only while it is the given one. */
  const when = <A extends Screen["at"]>(at: A) => {
    const now = screen();
    return now.at === at ? (now as Extract<Screen, { at: A }>) : undefined;
  };
  function practice(request: Request) {
    keepProgress();
    const lesson = request.kind === "free" ? newLesson(request.exercise) : undefined;
    if (lesson) show({ at: "lesson", lesson, request });
    else void start(request);
  }
  const practiseClip = ({ id, profileId, at, name, notes, tuning, bars, bpm }: Clip) =>
    show({
      at: "song",
      song: newSong(name, songOfTab(name, notes, { bars, bpm, tuning }), { id, profileId, at }),
    });
  /** Improvisations are kept in their own place, without a section. */
  function keepPlace(song: KeptSong, place: SongPlace): KeptSong {
    const changed = { ...song, ...place };
    songs
      .of(song.profileId)
      .then((all) => {
        if (all.some(({ id }) => id === song.id)) return songs.save(changed);
      })
      .catch(console.warn);
    return changed;
  }
  const daily = (): Request => ({
    kind: "session",
    plan: { kind: "daily", minutes: settings.minutes },
  });
  const assess = (discipline: DisciplineInfo | null) =>
    practice({ kind: "session", plan: { kind: "assess", discipline } });
  const ifPossible = (request: Request | null) =>
    request && canFollow(request) ? () => void follow(request) : undefined;
  const message = (title: string, hint: string) => (
    <main class="stage">
      <section class="prompt" aria-live="polite">
        <h1 class="small">{title}</h1>
        <p class="feedback">{hint}</p>
      </section>
    </main>
  );

  return (
    <>
      <Show when={leaving()}>
        <p class="toast" role="status">
          {t().backAgain}
        </p>
      </Show>
      {/* Who has no camera does not need to know it. */}
      <Show when={sight()?.error() !== "NotFoundError" && sight()} keyed>
        {(now) => <SightView sight={now} />}
      </Show>
      <Switch>
        <Match when={when("home")}>
          {(now) => (
            <Home
              error={now().error}
              onFollow={ifPossible(now().retry)}
              onStart={() => practice(daily())}
              onAssess={() => assess(null)}
              onTune={tune}
              onGo={(at) => show({ at })}
            />
          )}
        </Match>
        <Match when={screen().at === "levels"}>
          <Levels onAssess={assess} onBack={() => home()} />
        </Match>
        <Match when={screen().at === "free"}>
          <Free
            onPractice={(exercise) => practice({ kind: "free", exercise })}
            onBack={() => home()}
          />
        </Match>
        <Match when={when("lesson")} keyed>
          {({ lesson, request }) => (
            <LessonScreen
              lesson={lesson}
              onStart={() => start(request)}
              onBack={() => show({ at: "free" })}
            />
          )}
        </Match>
        <Match when={screen().at === "improvise"}>
          <Improvise
            onStart={() => start({ kind: "jam", plan: planJam() })}
            onOpen={(clip) => show({ at: "take", source: { clip } })}
            onBack={() => home()}
          />
        </Match>
        <Match when={when("jam")} keyed>
          {({ plan, listening }) => (
            <Jam
              plan={plan}
              listening={listening}
              onFinish={(take) => (take ? show({ at: "take", source: { take } }) : heardNothing())}
            />
          )}
        </Match>
        <Match when={when("take")} keyed>
          {({ source }) => (
            <TakeScreen
              source={source}
              onPractice={practiseClip}
              onDone={() => show({ at: "improvise" })}
            />
          )}
        </Match>
        <Match when={screen().at === "songs"}>
          <Songs
            onOpen={(song) => show({ at: "song", song })}
            onOpenClip={practiseClip}
            onBack={() => home()}
          />
        </Match>
        <Match when={when("song")} keyed>
          {({ song }) => (
            <SongScreen
              song={song}
              onStart={(place) => start({ kind: "song", song: keepPlace(song, place) })}
              onBack={goBack}
            />
          )}
        </Match>
        <Match when={when("songRun")} keyed>
          {({ song, listening }) => (
            <SongRun
              song={song}
              listening={listening}
              onFinish={(place) => show({ at: "song", song: keepPlace(song, place) })}
            />
          )}
        </Match>
        <Match when={screen().at === "settings"}>
          <Setup onBack={() => home()} />
        </Match>
        <Match when={screen().at === "trials"}>
          <Trials
            onStart={(trial) => start({ kind: "trial", trial })}
            onAmpTest={() => start({ kind: "ampTest" })}
            onBack={() => home()}
          />
        </Match>
        <Match when={when("trial")} keyed>
          {({ trial, listening }) => (
            <TrialRun
              trial={trial}
              listening={listening}
              onFinish={(report) => show({ at: "trialSummary", report })}
            />
          )}
        </Match>
        <Match when={when("trialSummary")} keyed>
          {({ report }) => <TrialSummary report={report} onBack={() => show({ at: "trials" })} />}
        </Match>
        <Match when={when("session")} keyed>
          {({ plan, listening }) => (
            <Session
              plan={plan}
              listening={listening}
              onFinish={(summary) => show({ at: "sessionSummary", summary })}
            />
          )}
        </Match>
        <Match when={when("sessionSummary")} keyed>
          {({ summary }) => (
            <SessionSummary
              summary={summary}
              onAgain={() =>
                summary.plan.kind === "assess"
                  ? assess(null)
                  : start({ kind: "session", plan: summary.plan })
              }
              onBack={() => home()}
            />
          )}
        </Match>
        <Match when={when("follow")} keyed>
          {({ exercise, past }) => (
            <Follow exercise={exercise} past={past} onFinish={() => show({ at: "free" })} />
          )}
        </Match>
        <Match when={screen().at === "progress"}>
          <ProgressScreen onBack={() => home()} />
        </Match>
        <Match when={screen().at === "opening"}>{message(t().opening, "\u00a0")}</Match>
        <Match when={screen().at === "quiet"}>{message(t().quiet, t().quietHint)}</Match>
        <Match when={when("playing")}>
          {(now) => (
            <Calibration
              heard={now().heard}
              input={now().input}
              gate={now().gate}
              onFollow={ifPossible(now().request)}
              onBack={() => home()}
            />
          )}
        </Match>
        <Match when={when("tuner")} keyed>
          {({ input }) => <Tuner input={input} onBack={() => home()} />}
        </Match>
        <Match when={when("practice")} keyed>
          {({ exercise, listening, past }) => (
            <Practice
              exercise={exercise}
              listening={listening}
              past={past}
              onFinish={({ progress }) => show({ at: "summary", exercise, progress })}
            />
          )}
        </Match>
        <Match when={when("tempo")} keyed>
          {({ exercise, listening, past }) => (
            <Tempo
              exercise={exercise}
              listening={listening}
              past={past}
              onFinish={(summary) => show({ at: "tempoSummary", exercise, summary })}
            />
          )}
        </Match>
        <Match when={when("tempoSummary")}>
          {(now) => (
            <TempoSummary
              summary={now().summary}
              onAgain={() => start({ kind: "free", exercise: now().exercise })}
              onBack={goBack}
            />
          )}
        </Match>
        <Match when={when("test")} keyed>
          {({ listening }) => (
            <AmpTest
              listening={listening}
              onFinish={(result) => show({ at: "testSummary", result })}
            />
          )}
        </Match>
        <Match when={when("summary")}>
          {(now) => (
            <Summary
              progress={now().progress}
              onAgain={() => start({ kind: "free", exercise: now().exercise })}
              onBack={goBack}
            />
          )}
        </Match>
        <Match when={when("testSummary")}>
          {(now) => (
            <TestSummary
              result={now().result}
              onAgain={() => start({ kind: "ampTest" })}
              onBack={goBack}
            />
          )}
        </Match>
      </Switch>
    </>
  );
}
