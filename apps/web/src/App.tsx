import type { AudioInput } from "@bassup/audio";
import { createSignal, Match, onCleanup, Switch } from "solid-js";
import { AmpTest, TEST_SECONDS, type TestResult, TestSummary } from "./AmpTest.tsx";
import { Calibration } from "./Calibration.tsx";
import { keepAwake, type Listening, startListening } from "./listen.ts";
import { type Exercise, Practice, type Progress, Summary } from "./Practice.tsx";
import { Setup } from "./Setup.tsx";
import { saveSettings, t } from "./settings.ts";

type Mode = Exercise | "test";
type Screen =
  | { at: "setup"; error: string | null }
  | { at: "opening" | "quiet" }
  | { at: "playing"; heard: number; input: AudioInput; gate: number }
  | { at: Mode; listening: Listening }
  | { at: "summary"; exercise: Exercise; progress: Progress }
  | { at: "testSummary"; result: TestResult };

export function App() {
  saveSettings();
  const [screen, setScreen] = createSignal<Screen>({ at: "setup", error: null });
  let stop = () => {};
  onCleanup(() => stop());

  function show(next: Screen) {
    stop();
    stop = () => {};
    setScreen(next);
  }
  const home = (error: string | null = null) => show({ at: "setup", error });

  async function start(mode: Mode) {
    show({ at: "opening" });
    const sleep = keepAwake();
    try {
      const listening = await startListening(mode === "test" ? TEST_SECONDS : 0, {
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
      setScreen({ at: mode, listening });
    } catch (error) {
      sleep();
      home(t().errors[(error as Error).name] ?? t().unknownError);
      console.error(error);
    }
  }

  /** The current screen, only while it is the given one. */
  const when = <A extends Screen["at"]>(at: A) => {
    const now = screen();
    return now.at === at ? (now as Extract<Screen, { at: A }>) : undefined;
  };
  // These screens share a shape, so they are told apart by hand.
  const listeningFor = (mode: Mode) => {
    const now = screen();
    return now.at === mode && "listening" in now ? now.listening : undefined;
  };

  const exercise = (kind: Exercise) => (
    <Match when={listeningFor(kind)} keyed>
      {(listening) => (
        <Practice
          exercise={kind}
          listening={listening}
          onFinish={(progress) => show({ at: "summary", exercise: kind, progress })}
        />
      )}
    </Match>
  );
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
        {(now) => <Setup error={now().error} onPractice={start} onTest={() => start("test")} />}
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
      {exercise("route")}
      {exercise("random")}
      <Match when={listeningFor("test")} keyed>
        {(listening) => (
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
          <TestSummary result={now().result} onAgain={() => start("test")} onBack={() => home()} />
        )}
      </Match>
    </Switch>
  );
}
