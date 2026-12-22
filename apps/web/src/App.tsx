import { createSignal, Match, onCleanup, Switch } from "solid-js";
import { AmpTest, TEST_SECONDS, type TestResult, TestSummary } from "./AmpTest.tsx";
import { keepAwake, type Listening, startListening } from "./listen.ts";
import { Practice, type Progress, Summary } from "./Practice.tsx";
import { Setup } from "./Setup.tsx";
import { saveSettings, t } from "./settings.ts";

type Mode = "practice" | "test";
type Screen =
  | { at: "setup"; error: string | null }
  | { at: "opening"; quiet: boolean }
  | { at: Mode; listening: Listening }
  | { at: "summary"; progress: Progress }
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
    setScreen({ at: "opening", quiet: false });
    const sleep = keepAwake();
    try {
      const listening = await startListening(mode === "test" ? TEST_SECONDS : 0, () =>
        setScreen({ at: "opening", quiet: true }),
      );
      stop = () => {
        sleep();
        void listening.input.close();
      };
      listening.input.onLost(() => home(t().errors.lost));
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
  // `practice` and `test` share a shape, so they are told apart by hand.
  const listeningFor = (mode: Mode) => {
    const now = screen();
    return now.at === mode && "listening" in now ? now.listening : undefined;
  };

  return (
    <Switch>
      <Match when={when("setup")}>
        {(now) => (
          <Setup
            error={now().error}
            onPractice={() => start("practice")}
            onTest={() => start("test")}
          />
        )}
      </Match>
      <Match when={when("opening")}>
        {(now) => (
          <main class="stage">
            <section class="prompt" aria-live="polite">
              <h1 class="small">{now().quiet ? t().quiet : t().opening}</h1>
              <p class="feedback">{now().quiet ? t().quietHint : "\u00a0"}</p>
            </section>
          </main>
        )}
      </Match>
      <Match when={listeningFor("practice")} keyed>
        {(listening) => (
          <Practice
            listening={listening}
            onFinish={(progress) => show({ at: "summary", progress })}
          />
        )}
      </Match>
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
            onAgain={() => start("practice")}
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
