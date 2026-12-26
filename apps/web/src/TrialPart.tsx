import type { TrialPart as Part } from "@bassup/content/trials";
import { hzToMidi } from "@bassup/core";
import { createSignal, onCleanup, Show } from "solid-js";
import { sight } from "./camera.ts";
import { createCues } from "./cues.ts";
import { Example, ExamplePlaces } from "./Example.tsx";
import { IconButton } from "./icons.tsx";
import { onToggle } from "./keys.ts";
import { Level } from "./Level.tsx";
import { type Listening, whenStill } from "./listen.ts";
import type { PassResult } from "./passes.ts";
import { settings, t, tuning } from "./settings.ts";
import { listenPlay } from "./strumming.ts";
import { addSight, recognizeBetween } from "./techniques.ts";

/** Beats and seconds before it starts. */
const COUNT = 3;
const COUNT_BEAT = 0.8;
/** Without a sound for this long, the player is not there or is not heard. */
const NOBODY_MS = 15_000;
/** Once the notes were heard, this long in silence ends the part. */
const CALM_MS = 3000;
/** The microphone hears the last click of the count this late, in seconds. */
const CLICK_ECHO = 0.6;
/** The same for the end of the example. */
const EXAMPLE_ECHO = 0.4;
/** What was recognized stays on the screen this long. */
const RESULT_MS = 2500;

const round = (value: number, digits: number) => Number(value.toFixed(digits));

type Phase = "example" | "yours" | "still" | "count" | "on" | "result" | "paused";

/** Something without an exercise: it is shown, played and listened to. */
export function TrialPart(props: {
  part: Part;
  listening: Listening;
  onPass: (result: PassResult) => void;
  onSkip: () => void;
  onStop: () => void;
}) {
  const { part, listening } = props;
  const { input, loudness } = listening;
  const [phase, setPhase] = createSignal<Phase>("example");
  const [left, setLeft] = createSignal(0);
  const [heard, setHeard] = createSignal(0);
  const [found, setFound] = createSignal<string | null>(null);
  const cues = createCues();
  let cancel = () => {};
  onCleanup(() => {
    cancel();
    cues.close();
  });

  function move(to: Phase) {
    cancel();
    cancel = () => {};
    cues.silence();
    setPhase(to);
  }

  /** The player decides when to start: with any note after the example. */
  function wait(after = EXAMPLE_ECHO) {
    move("yours");
    const from = input.now() + after;
    const start = (attack: number) => attack > from && getReady();
    // On a guitar, many strings at once have no note.
    const stops = [input.onNote(({ attack }) => start(attack)), listenPlay(input, start)];
    cancel = () => {
      for (const stop of stops) stop();
    };
  }

  function getReady() {
    move("still");
    cancel = whenStill(listening, () => {
      setPhase("count");
      setLeft(COUNT);
      for (let beat = 0; beat < COUNT; beat++) cues.click(0.05 + beat * COUNT_BEAT, "count");
      cues.click(0.05 + COUNT * COUNT_BEAT, "accent");
      const timer = setInterval(() => {
        setLeft((now) => now - 1);
        if (left() === 0) listen();
      }, 1000 * COUNT_BEAT);
      cancel = () => clearInterval(timer);
    });
  }

  function listen() {
    move("on");
    setHeard(0);
    setLeft(part.seconds);
    const from = input.now();
    const waiting = performance.now();
    /** The time counts from the first sound. */
    let started = 0;
    let lastSound = 0;
    const notes: { at: number; pitch: number }[] = [];
    let attacks = 0;
    const stops = [
      input.onNote(({ attack, hz, level }) => {
        if (attack - from < CLICK_ECHO && level < loudness().gate) return;
        notes.push({ at: attack, pitch: hzToMidi(hz, tuning().a4Hz) });
        setHeard(notes.length);
      }),
      input.onAttack(() => attacks++),
      input.onLevel((level) => {
        if (level < loudness().gate || (!started && input.now() - from < CLICK_ECHO)) return;
        lastSound = performance.now();
        started ||= lastSound;
      }),
    ];
    const timer = setInterval(() => {
      const at = performance.now();
      if (!started) {
        if (at - waiting > NOBODY_MS) wait(0);
        return;
      }
      const rest = part.seconds - (at - started) / 1000;
      setLeft(Math.max(0, Math.ceil(rest)));
      const isOver = Math.max(notes.length, attacks) >= part.expected && at - lastSound > CALM_MS;
      if (rest <= 0 || isOver) void end(from, notes);
    }, 200);
    cancel = () => {
      clearInterval(timer);
      for (const stop of stops) stop();
    };
  }

  /** Says what it recognized. */
  async function end(from: number, notes: readonly { at: number; pitch: number }[]) {
    move("result");
    setFound(null);
    let isGone = false;
    cancel = () => {
      isGone = true;
    };
    const to = input.now();
    const events = await recognizeBetween(listening, from, to).catch(() => null);
    if (isGone) return;
    const all = addSight(events ?? [], notes, sight()?.frames(from) ?? []);
    const names = Map.groupBy(all, ({ technique }) => technique);
    setFound(
      [...names].map(([name, { length }]) => `${t().techniques[name]} ×${length}`).join(" · "),
    );
    const result: PassResult = {
      from,
      to,
      right: notes.length,
      all: notes.length,
      extra: 0,
      clean: true,
      detail: {
        expected: part.expected,
        techniques: all.map(({ technique, at, from: low, to: high, heard: sound, seen }) => [
          technique,
          round(at - from, 2),
          round(low, 1),
          round(high, 1),
          sound,
          seen ?? null,
        ]),
      },
    };
    const timer = setTimeout(() => props.onPass(result), RESULT_MS);
    cancel = () => clearTimeout(timer);
  }

  const toggle = () => (phase() === "paused" ? getReady() : move("paused"));
  onToggle(toggle, () => phase() === "paused");

  const status = () => {
    if (phase() === "count") return String(left());
    return {
      example: t().example,
      yours: t().yourTurn,
      still: t().getReady,
      on: t().now,
      result: t().recognized,
      paused: t().paused,
    }[phase() as Exclude<Phase, "count">];
  };
  const feedback = () => {
    if (phase() === "paused") return t().pausedHint;
    if (phase() === "yours") return t().yourTurnHint;
    if (phase() === "still") return t().mute;
    if (phase() === "result") {
      return found() === null ? t().recognizing : [t().heardNotes(heard()), found()].join(" · ");
    }
    return phase() === "on" ? `${t().heardNotes(heard())} · ${t().seconds(left())}` : "\u00a0";
  };
  return (
    <main class="stage trial" classList={{ go: phase() === "on", resting: phase() === "paused" }}>
      <header>
        <span>{part.name[settings.language]}</span>
        <div class="buttons">
          <IconButton icon="eye" label={t().seeExample} onClick={() => move("example")} />
          <IconButton icon="skip" label={t().skipPart} onClick={props.onSkip} />
          <IconButton
            icon={phase() === "paused" ? "start" : "pause"}
            label={phase() === "paused" ? t().resume : t().pause}
            onClick={toggle}
          />
          <IconButton icon="close" label={t().stop} onClick={props.onStop} />
        </div>
      </header>
      <section class="prompt" aria-live="polite">
        <p class="status">{status()}</p>
        <h1 class="small">{part.say[settings.language]}</h1>
        <p class="feedback">{feedback()}</p>
        <Show when={phase() === "yours"}>
          <button type="button" class="primary" onClick={getReady}>
            {t().start}
          </button>
        </Show>
        <Show
          when={phase() === "example"}
          fallback={
            <>
              <p class="move">{"\u00a0"}</p>
              <ExamplePlaces notes={part.example} />
            </>
          }
        >
          <Example notes={part.example} onDone={() => wait()} />
        </Show>
      </section>
      <footer>
        <Level input={input} gate={loudness().gate} />
      </footer>
    </main>
  );
}
