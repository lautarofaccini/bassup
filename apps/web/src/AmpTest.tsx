import { encodeWav, type HeardNote } from "@bassup/audio";
import { formatNote, hzToMidi } from "@bassup/core";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { Heading } from "./Heading.tsx";
import { onSpace } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { noteName, stringName } from "./names.ts";
import { instrument, settings, t, tuning } from "./settings.ts";

/** Longest recording. A test at an easy pace takes about half. */
export const TEST_SECONDS = 300;
const FRETS = [0, 3, 5, 7, 12];
/** Without hurry: it only moves on alone when nothing is ever heard. */
const REMIND = 10_000;
const GIVE_UP = 30_000;
/** The note rings first, so the recording has all of it. */
const RING = 1500;
/** Plucks from before a pause do not end it, in seconds. */
const PAUSE_DEAF = 0.5;

interface Heard {
  midi: number;
  clarity: number;
  level: number;
  /** Seconds since the test asked for the note. */
  attack: number;
  confirmMs: number;
}

interface Step {
  string: number;
  fret: number;
  expected: number;
  /** Seconds from the start of the recording. */
  askedAt: number;
  /** Seconds of pauses before it, which are not in the recording. */
  skipped: number;
  heard: Heard | null;
  /** Notes detected while the strings should be still or ringing. */
  extra: Heard[];
}

export interface TestResult {
  readonly json: string;
  readonly steps: readonly Step[];
  readonly wav: Blob | null;
  /** To measure the detector with the recording: see fixtures/README.md. */
  readonly labels: string;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));
const isRight = ({ heard, expected }: Step) =>
  heard !== null && Math.round(heard.midi) === expected;

export function AmpTest(props: { listening: Listening; onFinish: (result: TestResult) => void }) {
  const { input, noise } = props.listening;
  const loudness = props.listening.loudness();
  const tuned = tuning();
  const steps: Step[] = tuned.strings.flatMap((open, string) =>
    FRETS.map((fret) => ({
      string,
      fret,
      expected: open.midi + fret,
      askedAt: 0,
      skipped: 0,
      heard: null,
      extra: [],
    })),
  );
  const [index, setIndex] = createSignal(0);
  const [phase, setPhase] = createSignal<"play" | "remind" | "ring" | "mute" | "paused">("play");
  const resting = () => phase() === "ring" || phase() === "mute";
  const step = () => steps[index()] as Step;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopWaiting = () => {};
  let finished = false;
  /** Seconds of the pauses, which the recording leaves out. */
  let skipped = 0;
  let pausedAt = 0;

  function toggle() {
    if (phase() === "paused") {
      input.record(true);
      skipped += input.now() - pausedAt;
      return ask(index());
    }
    clearTimeout(timer);
    stopWaiting();
    // The note was already heard: it goes on with the next one.
    if (resting() && index() + 1 < steps.length) setIndex(index() + 1);
    pausedAt = input.now();
    input.record(false);
    setPhase("paused");
  }
  onSpace(toggle);

  function ask(at: number) {
    if (at >= steps.length) return finish(steps.length);
    setIndex(at);
    setPhase("play");
    step().askedAt = round(input.now(), 3);
    step().skipped = skipped;
    timer = setTimeout(() => {
      setPhase("remind");
      timer = setTimeout(mute, GIVE_UP - REMIND);
    }, REMIND);
  }

  function ring() {
    clearTimeout(timer);
    setPhase("ring");
    timer = setTimeout(mute, RING);
  }

  function mute() {
    setPhase("mute");
    stopWaiting = whenStill(props.listening, () => ask(index() + 1));
  }

  function describe(note: HeardNote): Heard {
    return {
      midi: round(hzToMidi(note.hz, tuned.a4Hz), 2),
      clarity: round(note.clarity, 2),
      level: round(note.level, 4),
      attack: round(note.attack - step().askedAt, 2),
      confirmMs: Math.round(1000 * (note.confirmed - note.attack)),
    };
  }

  async function finish(done: number) {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    stopWaiting();
    const asked = steps.slice(0, done);
    const report = input.report();
    const recording = await input.recording();
    const result = {
      test: "amp",
      schema: 3,
      right: `${asked.filter(isRight).length}/${asked.length}`,
      extra: asked.reduce((sum, each) => sum + each.extra.length, 0),
      tuning: settings.tuningId,
      noise: round(noise.noise, 5),
      playing: round(loudness.playing, 4),
      gate: round(loudness.gate, 5),
      ...report,
      userAgent: navigator.userAgent,
      steps: asked,
    };
    props.onFinish({
      // One step per line: short enough to paste in a chat.
      json: JSON.stringify(result, null, 1)
        .replace(/\n {3,}/g, " ")
        .replace(/\n {2}\}/g, " }"),
      steps: asked,
      labels: JSON.stringify(
        {
          schema: 1,
          input: "mic",
          tuning: tuned.strings.map(formatNote),
          a4Hz: tuned.a4Hz,
          frets: instrument().frets,
          gate: loudness.gate,
          // Without the moment of a note that was not heard: it has to be added by hand.
          notes: asked.map(({ string, fret, askedAt, skipped, heard }) => ({
            string,
            fret,
            ...(heard && { attack: round(askedAt - skipped + heard.attack, 2) }),
          })),
        },
        null,
        2,
      ),
      wav: recording
        ? new Blob([encodeWav(recording.samples, recording.sampleRate)], { type: "audio/wav" })
        : null,
    });
  }

  onCleanup(
    input.onNote((note) => {
      if (phase() === "paused") {
        if (note.attack > pausedAt + PAUSE_DEAF) toggle();
      } else if (resting() || note.attack < step().askedAt) step().extra.push(describe(note));
      else {
        step().heard = describe(note);
        ring();
      }
    }),
  );
  onCleanup(() => {
    clearTimeout(timer);
    stopWaiting();
  });
  ask(0);
  const hint = () => {
    const now = phase();
    return now === "paused" ? t().pausedHint : t().testSteps[now];
  };

  return (
    <main class="stage" classList={{ resting: resting() || phase() === "paused" }}>
      <header>
        <span>{t().step(index() + 1, steps.length)}</span>
        <div class="toggles">
          <button type="button" onClick={toggle}>
            {phase() === "paused" ? t().resume : t().pause}
          </button>
          <button type="button" onClick={() => finish(index() + (step().heard ? 1 : 0))}>
            {t().stop}
          </button>
        </div>
      </header>
      <section class="prompt" aria-live="polite">
        <p class="string-name">{stringName(step().string)}</p>
        <Heading text={t().fret(step().fret)} />
        <p class="feedback">{hint()}</p>
        <Neck at={[step()]} />
      </section>
      <footer>
        <p class="error">{loudness.noisy ? t().loud : "\u00a0"}</p>
        <Level input={input} gate={loudness.gate} />
      </footer>
    </main>
  );
}

export function TestSummary(props: {
  result: TestResult;
  onAgain: () => void;
  onBack: () => void;
}) {
  const [copied, setCopied] = createSignal(false);
  const failed = () => props.result.steps.filter((step) => !isRight(step));
  const wavUrl = props.result.wav && URL.createObjectURL(props.result.wav);
  const labelsUrl = URL.createObjectURL(new Blob([props.result.labels]));
  onCleanup(() => {
    if (wavUrl) URL.revokeObjectURL(wavUrl);
    URL.revokeObjectURL(labelsUrl);
  });
  return (
    <main class="setup">
      <h1>{t().testDone}</h1>
      <p>{t().detected(props.result.steps.length - failed().length, props.result.steps.length)}</p>
      <ul>
        <For each={failed()}>
          {(step) => (
            <li>
              {stringName(step.string)}, {t().fret(step.fret)}. {t().heard}:{" "}
              {step.heard ? noteName(Math.round(step.heard.midi)) : t().nothingHeard}
            </li>
          )}
        </For>
      </ul>
      <p>{t().testShare}</p>
      <div class="actions">
        <button
          type="button"
          class="primary"
          onClick={async () => {
            await navigator.clipboard.writeText(props.result.json);
            setCopied(true);
          }}
        >
          {copied() ? t().copied : t().copy}
        </button>
        <Show when={wavUrl}>
          {(url) => (
            <>
              <a class="button" href={url()} download={`bassup-${settings.tuningId}.wav`}>
                {t().download}
              </a>
              <a class="button" href={labelsUrl} download={`bassup-${settings.tuningId}.json`}>
                {t().downloadLabels}
              </a>
            </>
          )}
        </Show>
        <button type="button" onClick={() => props.onAgain()}>
          {t().again}
        </button>
        <button type="button" onClick={() => props.onBack()}>
          {t().back}
        </button>
        <small>{t().testPrivate}</small>
      </div>
      <pre>{props.result.json}</pre>
    </main>
  );
}
