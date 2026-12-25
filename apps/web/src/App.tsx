import type { AudioInput } from "@bassup/audio";
import type { DisciplineInfo, Exercise } from "@bassup/content";
import type { Trial } from "@bassup/content/trials";
import { type InstrumentKind, songOfTab } from "@bassup/core";
import { createSignal, lazy, Match, onCleanup, Show, Switch } from "solid-js";
import type { TestResult } from "./AmpTest.tsx";
import { createBack, leaving } from "./back.ts";
import { Calibration, Dots } from "./Calibration.tsx";
import { CameraCorner } from "./CameraCorner.tsx";
import { sight, useCamera } from "./camera.ts";
import type { Clip } from "./clips.ts";
import { type Lesson, newLesson } from "./Help.tsx";
import { Home } from "./Home.tsx";
import { type JamPlan, planJam } from "./jam.ts";
import { JAM_SECONDS, SONG_LOOP_SECONDS, TEST_SECONDS, TRIAL_SECONDS } from "./lengths.ts";
import { keepAwake, type Listening, openTuner, startListening } from "./listen.ts";
import { Path } from "./Path.tsx";
import { Play } from "./Play.tsx";
import {
  keepProgress,
  loadPast,
  type Past,
  saveProfileSettings,
  switchInstrument,
} from "./progress.ts";
import type { Progress } from "./questions.ts";
import type { SessionPlan, SessionSummaryData } from "./Session.tsx";
import { PLACES, type PlaceName } from "./Shell.tsx";
import { saveSettings, setSettings, settings, t } from "./settings.ts";
import { type KeptSong, newSong, type SongPlace, songs } from "./songs.ts";
import { CHORD_SECONDS } from "./strumming.ts";
import type { TempoSummaryData } from "./Tempo.tsx";
import type { TrialReport } from "./Trials.tsx";
import type { Take } from "./take.ts";
import { Welcome } from "./Welcome.tsx";

const songScreens = () => import("./songScreens.ts");
const practiceScreens = () => import("./practiceScreens.ts");
const gearScreens = () => import("./gearScreens.ts");
const Follow = lazy(async () => ({ default: (await practiceScreens()).Follow }));
const LessonScreen = lazy(async () => ({ default: (await practiceScreens()).LessonScreen }));
const Practice = lazy(async () => ({ default: (await practiceScreens()).Practice }));
const Summary = lazy(async () => ({ default: (await practiceScreens()).Summary }));
const Session = lazy(async () => ({ default: (await practiceScreens()).Session }));
const SessionSummary = lazy(async () => ({ default: (await practiceScreens()).SessionSummary }));
const Tempo = lazy(async () => ({ default: (await practiceScreens()).Tempo }));
const TempoSummary = lazy(async () => ({ default: (await practiceScreens()).TempoSummary }));
const SongScreen = lazy(async () => ({ default: (await songScreens()).SongScreen }));
const SongRun = lazy(async () => ({ default: (await songScreens()).SongRun }));
const Jam = lazy(async () => ({ default: (await songScreens()).Jam }));
const TakeScreen = lazy(async () => ({ default: (await songScreens()).TakeScreen }));
const Gear = lazy(async () => ({ default: (await gearScreens()).Gear }));
const Known = lazy(async () => ({ default: (await gearScreens()).Known }));
const ProfileScreen = lazy(async () => ({ default: (await gearScreens()).ProfileScreen }));
const Licenses = lazy(async () => ({ default: (await gearScreens()).Licenses }));
const CameraCheck = lazy(async () => ({ default: (await gearScreens()).CameraCheck }));
const Tuner = lazy(async () => ({ default: (await gearScreens()).Tuner }));
const AmpTest = lazy(async () => ({ default: (await gearScreens()).AmpTest }));
const TestSummary = lazy(async () => ({ default: (await gearScreens()).TestSummary }));
const Trials = lazy(async () => ({ default: (await gearScreens()).Trials }));
const TrialRun = lazy(async () => ({ default: (await gearScreens()).TrialRun }));
const Options = lazy(async () => ({ default: (await gearScreens()).Options }));
const TrialSummary = lazy(async () => ({ default: (await gearScreens()).TrialSummary }));

/** They are small, and nobody should wait for them later. */
const PRELOAD_MS = 1500;

/** What the player asked for. */
type FreeRequest = { kind: "free"; exercise: Exercise };
type Request =
  | FreeRequest
  | { kind: "session"; plan: SessionPlan }
  | { kind: "trial"; trial: Trial }
  | { kind: "ampTest" }
  /** Learns again how loud the bass sounds, and nothing else. */
  | { kind: "calibrate" }
  | { kind: "jam"; plan: JamPlan }
  | { kind: "song"; song: KeptSong };

/** How much sound to keep for a report. */
const SECONDS = {
  free: 0,
  session: 0,
  calibrate: 0,
  ampTest: TEST_SECONDS,
  trial: TRIAL_SECONDS,
  jam: JAM_SECONDS,
  song: 0,
};

/** The latest sound, for what is played with many strings at once. */
const LOOPS: Partial<Record<Request["kind"], number>> = {
  free: CHORD_SECONDS,
  session: CHORD_SECONDS,
  song: SONG_LOOP_SECONDS,
};

type Screen =
  /** `retry` is what the microphone did not allow. */
  | { at: "today"; error: string | null; retry: Request | null }
  | {
      at:
        | "welcome"
        | "opening"
        | "quiet"
        | "path"
        | "gear"
        | "known"
        | "profile"
        | "camera"
        | "options"
        | "trials"
        | "licenses";
    }
  | { at: "play"; error?: string }
  | { at: "jam"; plan: JamPlan; listening: Listening }
  | { at: "take"; source: { take: Take } | { clip: Clip } }
  | { at: "song"; song: KeptSong }
  | { at: "songRun"; song: KeptSong; listening: Listening }
  | { at: "trial"; trial: Trial; listening: Listening }
  | { at: "trialSummary"; report: TrialReport }
  | { at: "playing"; heard: number; input: AudioInput; gate: number; request: Request }
  | { at: "lesson"; lesson: Lesson; request: FreeRequest }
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

/** Where "back" goes. What is not here goes to the first place. */
const PARENT: Partial<Record<Screen["at"], "path" | "play" | "gear" | "options" | "trials">> = {
  lesson: "path",
  follow: "path",
  practice: "path",
  tempo: "path",
  summary: "path",
  tempoSummary: "path",
  known: "path",
  profile: "gear",
  camera: "gear",
  options: "gear",
  trials: "options",
  licenses: "options",
  trial: "trials",
  trialSummary: "trials",
  test: "trials",
  testSummary: "trials",
  jam: "play",
  take: "play",
  song: "play",
  songRun: "play",
};
/** An exercise only needs what the camera saw a moment ago. */
const CAMERA_SECONDS = 20;
/** The same for a whole pass of a tablature. */
const SONG_SECONDS = 600;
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
  const [screen, setScreen] = createSignal<Screen>(
    settings.welcomed ? { at: "today", error: null, retry: null } : { at: "welcome" },
  );
  /** The latest place: the tuner goes back to it. */
  let place: PlaceName = "today";
  const preload = setTimeout(() => {
    for (const load of [practiceScreens, gearScreens, songScreens]) load().catch(console.warn);
  }, PRELOAD_MS);
  onCleanup(() => clearTimeout(preload));
  let stop = () => {};
  onCleanup(() => stop());
  const expectBack = createBack(() => {
    goBack();
    return screen().at !== "today";
  });

  function change(next: Screen) {
    setScreen(next);
    const found = PLACES.find((each) => each === next.at);
    if (found) place = found;
    expectBack(next.at === "today" ? 0 : PLAYING.has(next.at) ? 2 : 1);
  }
  function show(next: Screen) {
    stop();
    stop = () => {};
    change(next);
    window.scrollTo(0, 0);
  }
  function goBack() {
    const { at } = screen();
    const parent = PARENT[at];
    if (at === "welcome" && before()) stay();
    else if (parent) show({ at: parent });
    else if (at === "tuner") go(place);
    else home();
  }
  const home = (error: string | null = null, retry: Request | null = null) =>
    show({ at: "today", error, retry });
  const go = (to: PlaceName) => (to === "today" ? home() : show({ at: to }));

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
    const move = (next: Screen) => {
      if (!left) change(next);
    };
    try {
      const loop = settings.instrument === "guitar" ? LOOPS[request.kind] : undefined;
      const listening = await startListening(
        {
          recordSeconds: loop ?? SECONDS[request.kind],
          loops: loop !== undefined,
          fixed: request.kind === "ampTest",
          again: again || request.kind === "trial" || request.kind === "calibrate",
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
          onQuiet: () => move({ at: "quiet" }),
          onPlay: (heard, input, gate) => move({ at: "playing", heard, input, gate, request }),
          onUnheard: () => {
            if (!left) void start(request, true);
          },
        },
      );
      if (left) return;
      if (request.kind === "calibrate") return show({ at: "gear" });
      if (request.kind === "free" || request.kind === "session") {
        closeCamera = useCamera(() => listening.input.now(), CAMERA_SECONDS);
      }
      if (request.kind === "jam") {
        closeCamera = useCamera(() => listening.input.now(), JAM_SECONDS, 2);
        return move({ at: "jam", plan: request.plan, listening });
      }
      if (request.kind === "song") {
        closeCamera = useCamera(() => listening.input.now(), SONG_SECONDS);
        return move({ at: "songRun", song: request.song, listening });
      }
      if (request.kind === "ampTest") return move({ at: "test", listening });
      if (request.kind === "trial") return move({ at: "trial", trial: request.trial, listening });
      if (request.kind === "session") return move({ at: "session", plan: request.plan, listening });
      const { exercise } = request;
      const past = await loadPast(exercise);
      move({ at: exercise.tempo ? "tempo" : "practice", exercise, listening, past });
    } catch (error) {
      sleep();
      fail(error, request);
    }
  }

  function fail(error: unknown, retry: Request | null = null) {
    home(t().errors[(error as Error).name] ?? t().unknownError, retry);
    console.error(error);
  }

  /** What was played before, to go back to it from an instrument that is new. */
  const [before, setBefore] = createSignal<InstrumentKind | null>(null);
  /** To another instrument. The first time it is prepared, like the app was. */
  function learn(kind: InstrumentKind) {
    const from = settings.instrument;
    const started = [...new Set([...settings.started, from])];
    setSettings("started", started);
    switchInstrument(kind);
    if (started.includes(kind)) return;
    setBefore(from);
    show({ at: "welcome" });
  }
  function stay() {
    const from = before();
    if (from) switchInstrument(from);
    home();
  }
  const heardNothing = () => show({ at: "play", error: t().nothingPlayed });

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
    if (request.kind === "free") {
      const lesson = newLesson(request.exercise);
      if (lesson) return show({ at: "lesson", lesson, request });
    }
    void start(request);
  }
  async function practiseClip({ id, profileId, at, name, notes, tuning, bars, bpm }: Clip) {
    const song = newSong(name, songOfTab(name, notes, { bars, bpm, tuning }), {
      id,
      profileId,
      at,
    });
    const all = await songs.of(profileId).catch(() => []);
    const before = all.find((each) => each.id === id);
    const isSame = before?.song.bars.length === bars;
    show({
      at: "song",
      song: before && isSame ? { ...before, name, song: song.song } : song,
    });
  }
  function keepPlace(song: KeptSong, place: SongPlace): KeptSong {
    const changed = { ...song, ...place };
    songs.save(changed).catch(console.warn);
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
  const message = (title: string, hint?: string) => (
    <main class="stage poster">
      <section class="prompt" aria-live="polite">
        <Dots heard={0} />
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
      <Show
        when={screen().at !== "camera" && sight()?.error() !== "NotFoundError" && sight()}
        keyed
      >
        {(now) => <CameraCorner sight={now} />}
      </Show>
      <Switch>
        <Match when={screen().at === "welcome"}>
          <Welcome
            onStart={() => home()}
            onAssess={() => assess(null)}
            onBack={before() ? stay : undefined}
          />
        </Match>
        <Match when={when("today")}>
          {(now) => (
            <Home
              error={now().error}
              onFollow={ifPossible(now().retry)}
              onStart={() => practice(daily())}
              onTune={tune}
              onInstrument={learn}
              onGo={go}
            />
          )}
        </Match>
        <Match when={screen().at === "path"}>
          <Path
            onPractice={(exercise) => practice({ kind: "free", exercise })}
            onAssess={assess}
            onKnown={() => show({ at: "known" })}
            onTune={tune}
            onInstrument={learn}
            onGo={go}
          />
        </Match>
        <Match when={screen().at === "known"}>
          <Known onBack={goBack} />
        </Match>
        <Match when={when("play")} keyed>
          {({ error }) => (
            <Play
              error={error}
              onImprovise={() => start({ kind: "jam", plan: planJam() })}
              onOpenSong={(song) => show({ at: "song", song })}
              onOpenClip={(clip) => show({ at: "take", source: { clip } })}
              onTune={tune}
              onInstrument={learn}
              onGo={go}
            />
          )}
        </Match>
        <Match when={screen().at === "gear"}>
          <Gear
            onCalibrate={() => start({ kind: "calibrate" })}
            onCamera={() => show({ at: "camera" })}
            onProfile={() => show({ at: "profile" })}
            onMore={() => show({ at: "options" })}
            onTune={tune}
            onInstrument={learn}
            onGo={go}
          />
        </Match>
        <Match when={screen().at === "options"}>
          <Options
            onTrials={() => show({ at: "trials" })}
            onLicenses={() => show({ at: "licenses" })}
            onBack={goBack}
          />
        </Match>
        <Match when={screen().at === "profile"}>
          <ProfileScreen onBack={goBack} />
        </Match>
        <Match when={screen().at === "licenses"}>
          <Licenses onBack={goBack} />
        </Match>
        <Match when={screen().at === "camera"}>
          <CameraCheck onBack={goBack} />
        </Match>
        <Match when={when("lesson")} keyed>
          {({ lesson, request }) => (
            <LessonScreen
              lesson={lesson}
              exercise={request.exercise}
              onStart={() => start(request)}
              onBack={goBack}
            />
          )}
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
          {({ source }) => <TakeScreen source={source} onPractice={practiseClip} onDone={goBack} />}
        </Match>
        <Match when={when("song")} keyed>
          {({ song }) => (
            <SongScreen
              song={song}
              onStart={(place) => start({ kind: "song", song: keepPlace(song, place) })}
              onKeep={(place) => keepPlace(song, place)}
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
        <Match when={screen().at === "trials"}>
          <Trials
            onStart={(trial) => start({ kind: "trial", trial })}
            onAmpTest={() => start({ kind: "ampTest" })}
            onBack={goBack}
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
          {({ exercise, past }) => <Follow exercise={exercise} past={past} onFinish={goBack} />}
        </Match>
        <Match when={screen().at === "opening"}>{message(t().opening)}</Match>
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
          {({ input }) => <Tuner input={input} onBack={goBack} />}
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
