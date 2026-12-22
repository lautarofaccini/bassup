import type { AudioInput } from "@bassup/audio";
import type { Exercise } from "@bassup/content";
import { createSignal, Match, onCleanup, Switch } from "solid-js";
import { AmpTest, TEST_SECONDS, type TestResult, TestSummary } from "./AmpTest.tsx";
import { Calibration } from "./Calibration.tsx";
import { keepAwake, type Listening, openTuner, startListening } from "./listen.ts";
import { Practice, type Progress, Summary } from "./Practice.tsx";
import { ProgressScreen } from "./ProgressScreen.tsx";
import { keepProgress, loadPast, type Past, saveProfileSettings } from "./progress.ts";
import { Setup } from "./Setup.tsx";
import { saveSettings, t } from "./settings.ts";
import { Tempo, TempoSummary, type TempoSummaryData } from "./Tempo.tsx";
import { Tuner } from "./Tuner.tsx";

type Screen =
  | { at: "setup"; error: string | null }
  | { at: "opening" | "quiet" | "progress" }
  | { at: "playing"; heard: number; input: AudioInput; gate: number }
  | { at: "tuner"; input: AudioInput }
  | { at: "practice"; exercise: Exercise; listening: Listening; past: Past }
  | { at: "tempo"; exercise: Exercise; listening: Listening; past: Past }
  | { at: "tempoSummary"; exercise: Exercise; summary: TempoSummaryData }
  | { at: "test"; listening: Listening }
  | { at: "summary"; exercise: Exercise; progress: Progress }
  | { at: "testSummary"; result: TestResult };

export function App() {
  saveSettings();
  saveProfileSettings();
  const [screen, setScreen] = createSignal<Screen>({ at: "setup", error: null });
  let stop = () => {};
  onCleanup(() => stop());

  function show(next: Screen) {
    stop();
    stop = () => {};
    setScreen(next);
  }
  const home = (error: string | null = null) => show({ at: "setup", error });

  /** Without an exercise, the amp test. */
  async function start(exercise?: Exercise) {
    show({ at: "opening" });
    const sleep = keepAwake();
    try {
      const listening = await startListening(exercise ? 0 : TEST_SECONDS, {
        onOpen(input) {
          stop = () => {
            sleep();
            void input.close();
          };
          input.onLost(() => home(t().errors.lost));
        },
        onQuiet: () => setScreen({ at: "quiet" }),
        onPlay: (heard, input, gate) => setScreen({ at: "playing", heard, input, gate }),
      });
      if (!exercise) return setScreen({ at: "test", listening });
      const past = await loadPast(exercise);
      setScreen({ at: exercise.tempo ? "tempo" : "practice", exercise, listening, past });
    } catch (error) {
      sleep();
      fail(error);
    }
  }

  function fail(error: unknown) {
    home(t().errors[(error as Error).name] ?? t().unknownError);
    console.error(error);
  }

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
      setScreen({ at: "tuner", input });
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
  function practice(exercise: Exercise) {
    keepProgress();
    void start(exercise);
  }
  const message = (title: string, hint: string) => (
    <main class="stage">
      <section class="prompt" aria-live="polite">
        <h1 class="small">{title}</h1>
        <p class="feedback">{hint}</p>
      </section>
    </main>
  );

  return (
    <Switch>
      <Match when={when("setup")}>
        {(now) => (
          <Setup
            error={now().error}
            onPractice={practice}
            onTest={() => start()}
            onTune={tune}
            onProgress={() => show({ at: "progress" })}
          />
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
            onFinish={(progress) => show({ at: "summary", exercise, progress })}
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
            onAgain={() => start(now().exercise)}
            onBack={() => home()}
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
            onAgain={() => start(now().exercise)}
            onBack={() => home()}
          />
        )}
      </Match>
      <Match when={when("testSummary")}>
        {(now) => (
          <TestSummary result={now().result} onAgain={() => start()} onBack={() => home()} />
        )}
      </Match>
    </Switch>
  );
}
