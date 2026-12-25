import type { TrialStep } from "@bassup/content/trials";
import { hzToMidi, midiAt, type Position, positionsOf } from "@bassup/core";
import {
  type Camera,
  createNeckView,
  findTouch,
  type Hands,
  type HandsFrame,
  listCameras,
  middleTips,
  type NeckMarks,
  type NeckSpot,
  type NeckView,
  openCamera,
  openHands,
  type Point,
  type Tips,
  watchNeck,
} from "@bassup/vision";
import modelUrl from "@bassup/vision/hand.task?url&no-inline";
import loaderUrl from "@mediapipe/tasks-vision/vision_wasm_internal.js?url&no-inline";
import wasmUrl from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url&no-inline";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { IconButton } from "./icons.tsx";
import { onToggle } from "./keys.ts";
import type { Listening } from "./listen.ts";
import { Neck } from "./Neck.tsx";
import { noteName, stringName } from "./names.ts";
import { instrument, setSettings, settings, t, tuning } from "./settings.ts";

type CameraStep = Extract<TrialStep, { kind: "camera" }>;
type FilmStep = Extract<TrialStep, { kind: "film" }>;
type Target = CameraStep["positions"][number];
type Phase =
  "opening" | "looking" | "framing" | "marking" | "checking" | "playing" | "paused" | "failed";

/** The camera is measured also without sound: each place has its time. */
const HOLD_MS = 6000;
/** The finger stays on its place at the end of that time, or when the note sounds. */
const LOOK_MS = 700;
/** A slow computer gets this much more to see at least one frame. */
const LATE_MS = 3000;
/** To get in playing position, without a note that takes the photo. */
const PHOTO_SECONDS = 5;
/** A look that takes longer than this is followed by a rest just as long. */
const SLOW_MS = 60;
/** Plucks from before a pause do not end it, in seconds. */
const PAUSE_DEAF = 0.5;
/** The neck stays in sight this long before the first note. */
const STEADY_MS = 3000;
/** A hand that goes by does not start the count again. */
const LOST_MS = 1500;
const VIDEO_BITS = 2_500_000;
/** In the order that they are asked. */
const MARKS = ["nutLow", "nutHigh", "twelveLow", "twelveHigh"] as const;
const FRETS = Array.from({ length: 13 }, (_, i) => i);

const round = (value: number, digits: number) => Number(value.toFixed(digits));
const percentile = (values: readonly number[], at: number) =>
  round([...values].sort((a, b) => a - b)[Math.floor(values.length * at)] ?? 0, 1);

/** The camera with the neck already found. Who receives it has to close it. */
export interface Film {
  readonly video: HTMLVideoElement;
  /** Width against height. */
  readonly ratio: number;
  /** Looks for the hands until it is told to stop. */
  watch(onFrame: (frame: HandsFrame) => void): () => void;
  /** The recording waits. */
  hold(on: boolean): void;
  /** Stops, and gives the recording. */
  finish(): Promise<{ data: Record<string, unknown>; film: Blob | null }>;
  close(): void;
}

/** Some other thing may look like a hand. */
function isOnNeck(view: NeckView, tips: Tips): boolean {
  const near = tips.filter((tip) => {
    const { fret, string } = view.spotOf(tip);
    return fret > -2 && fret < 16 && string > -3 && string < tuning().strings.length + 2;
  });
  return near.length > 1;
}

/** How much the camera gets right, with the places known beforehand. */
export function CameraTrial(props: {
  step: CameraStep | FilmStep;
  listening: Listening;
  /** The neck is in sight, for a step that films. */
  onReady: (film: Film) => void;
  onFinish: (data: Record<string, unknown>, video: Blob | null) => void;
  /** The recording waits too. */
  onPause: (on: boolean) => void;
  /** Ended before the last note. */
  onStop: (data: Record<string, unknown> | null, video: Blob | null) => void;
}) {
  const { input } = props.listening;
  const { step } = props;
  const targets =
    step.kind === "camera"
      ? step.positions.filter((each) => midiAt(instrument(), tuning(), each) !== null)
      : [];
  const [phase, setPhase] = createSignal<Phase>("opening");
  const [error, setError] = createSignal("");
  const [cameras, setCameras] = createSignal<MediaDeviceInfo[]>([]);
  const [points, setPoints] = createSignal<Point[]>([]);
  const [bad, setBad] = createSignal(false);
  const [index, setIndex] = createSignal(0);
  const [wrong, setWrong] = createSignal<number | null>(null);
  /** Seconds to the photo, or to the end of a place. */
  const [left, setLeft] = createSignal<number | null>(null);
  const [seen, setSeen] = createSignal<Tips | null>(null);
  const [neck, setNeck] = createSignal<{ marks: NeckMarks; view: NeckView } | null>(null);
  const [size, setSize] = createSignal({ width: 16, height: 9 });
  const target = () => targets[index()] as Target;

  const video = (<video class="camera" muted playsinline autoplay />) as HTMLVideoElement;
  const photo = (<canvas class="camera" />) as HTMLCanvasElement;
  let camera: Camera | undefined;
  let hands: Hands | undefined;
  let recorder: MediaRecorder | undefined;
  let videoFrom = 0;
  let gone = false;
  /** Somebody else uses the camera now. */
  let isGiven = false;
  let cancel = () => {};
  let stopWatching = () => {};
  /** Times that it looked for the neck. */
  const neckCosts: number[] = [];
  let necksFound = 0;
  let isMarked = false;
  let pausedAt = 0;
  let startTimer = () => {};
  const chunks: Blob[] = [];
  const costs: number[] = [];
  const results: Record<string, unknown>[] = [];
  /** Frames since the last note, while it matters. */
  let frames: (Tips | null)[] | null = null;
  let played = { from: 0, to: 0, frames: 0 };

  onCleanup(() => {
    gone = true;
    cancel();
    if (!isGiven) close();
  });

  function close() {
    stopWatching();
    if (recorder && recorder.state !== "inactive") recorder.stop();
    hands?.close();
    camera?.close();
  }

  async function open(deviceId: string) {
    cancel();
    stopWatching();
    setPhase("opening");
    try {
      camera?.close();
      camera = await openCamera(deviceId);
      if (gone) return camera.close();
      if (deviceId) setSettings("cameraId", camera.deviceId);
      setCameras(await listCameras());
      video.srcObject = camera.stream;
      await video.play();
      hands ??= await openHands({
        loaderUrl,
        wasmUrl,
        modelUrl,
        hands: step.kind === "film" ? 2 : 1,
      });
      if (gone) return hands.close();
      setSize({ width: video.videoWidth, height: video.videoHeight });
      search();
    } catch (cause) {
      if (gone) return;
      console.error(cause);
      setError(t().cameraErrors[(cause as Error).name] ?? t().cameraFailed);
      setPhase("failed");
    }
  }

  function setMarks(marks: NeckMarks) {
    const view = createNeckView(marks, tuning().strings.length);
    if (view) setNeck({ marks, view });
    return view !== null;
  }

  /** Looks for the neck by itself, and starts when it has been in sight for a while. */
  function search() {
    setPhase("looking");
    setNeck(null);
    setLeft(null);
    isMarked = false;
    let since = 0;
    let last = 0;
    stopWatching = watchNeck(video, tuning().strings.length, instrument().frets, (marks, ms) => {
      neckCosts.push(ms);
      const now = performance.now();
      if (marks && setMarks(marks)) {
        necksFound++;
        last = now;
        since ||= now;
      }
    });
    const timer = setInterval(() => {
      if (!since) return;
      const now = performance.now();
      if (now - last > LOST_MS) {
        since = 0;
        setNeck(null);
        return void setLeft(null);
      }
      const rest = STEADY_MS - (now - since);
      if (rest <= 0) return play();
      setLeft(Math.ceil(rest / 1000));
    }, 100);
    cancel = () => clearInterval(timer);
  }

  /** In playing position, any note takes the photo. */
  function frame() {
    cancel();
    stopWatching();
    setPhase("framing");
    setNeck(null);
    isMarked = true;
    setPoints([]);
    setLeft(null);
    const stop = input.onNote(shoot);
    let timer = 0;
    cancel = () => {
      clearInterval(timer);
      stop();
    };
    startTimer = () => {
      clearInterval(timer);
      setLeft(PHOTO_SECONDS);
      timer = window.setInterval(() => {
        setLeft((left() ?? 0) - 1);
        if (left() === 0) shoot();
      }, 1000);
    };
    function shoot() {
      cancel();
      setLeft(null);
      photo.width = video.videoWidth;
      photo.height = video.videoHeight;
      photo.getContext("2d")?.drawImage(video, 0, 0);
      setPhase("marking");
    }
  }

  function mark(event: MouseEvent) {
    if (phase() !== "marking") return;
    const box = photo.getBoundingClientRect();
    const at = {
      x: (event.clientX - box.left) / box.width,
      y: (event.clientY - box.top) / box.height,
    };
    const all = [...points(), at];
    setPoints(all);
    setBad(false);
    if (all.length < MARKS.length) return;
    const [nutLow, nutHigh, twelveLow, twelveHigh] = all as [Point, Point, Point, Point];
    const marks: NeckMarks = { nutLow, nutHigh, twelveLow, twelveHigh };
    if (setMarks(marks)) return void setPhase("checking");
    setBad(true);
    setPoints([]);
  }

  function record() {
    const stream = camera?.stream;
    if (!stream || !("MediaRecorder" in window)) return;
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/mp4"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    try {
      recorder = new MediaRecorder(stream, {
        ...(mimeType && { mimeType }),
        videoBitsPerSecond: VIDEO_BITS,
      });
      recorder.ondataavailable = ({ data }) => chunks.push(data);
      recorder.start(1000);
      videoFrom = input.now();
    } catch (cause) {
      console.warn(cause); // The report is still useful without the video.
    }
  }

  function play() {
    record();
    played = { from: performance.now(), to: 0, frames: 0 };
    if (step.kind === "camera") return follow();
    cancel();
    cancel = () => {};
    isGiven = true;
    props.onReady({
      video,
      ratio: size().width / size().height,
      watch(onFrame) {
        // It stopped when it changed its place on the page.
        void video.play();
        const from = performance.now();
        const before = played.frames;
        const stop = look((spots, at) => onFrame({ at, hands: spots }));
        return () => {
          stop();
          watched += performance.now() - from;
          watchedFrames += played.frames - before;
        };
      },
      hold(on) {
        if (on && recorder?.state === "recording") recorder.pause();
        if (!on && recorder?.state === "paused") recorder.resume();
      },
      async finish() {
        const film = await endRecording();
        const fps = round((1000 * watchedFrames) / Math.max(1, watched), 1);
        return { data: { ...cameraReport(), fps }, film };
      },
      close,
    });
  }
  let watched = 0;
  let watchedFrames = 0;

  function follow() {
    cancel();
    setPhase("playing");
    const looking = look();
    const stopNotes = listenNotes();
    cancel = () => {
      looking();
      stopNotes();
    };
  }

  /** Goes on with the same place. */
  function toggle() {
    if (phase() === "paused") {
      if (recorder?.state === "paused") recorder.resume();
      props.onPause(false);
      played = { ...played, from: played.from + performance.now() - pausedAt };
      return follow();
    }
    if (phase() !== "playing") return;
    cancel();
    frames = null;
    pausedAt = performance.now();
    if (recorder?.state === "recording") recorder.pause();
    props.onPause(true);
    setWrong(null);
    setPhase("paused");
    const from = input.now() + PAUSE_DEAF;
    cancel = input.onNote(({ attack }) => {
      if (attack > from) toggle();
    });
  }
  onToggle(toggle);

  /** Looks for the hands in every frame that arrives. */
  function look(onSpots?: (spots: NeckSpot[][], at: number) => void) {
    let request = 0;
    let rest = 0;
    const next = () => {
      request = video.requestVideoFrameCallback(() => {
        const from = performance.now();
        const at = neck();
        const time = input.now();
        const all = at
          ? (hands?.find(video, at.marks, from) ?? []).filter((tips) => isOnNeck(at.view, tips))
          : [];
        const found = all[0] ?? null;
        if (at) {
          onSpots?.(
            all.map((tips) => tips.map((tip) => at.view.spotOf(tip))),
            time,
          );
        }
        const cost = performance.now() - from;
        costs.push(cost);
        played = { ...played, to: from, frames: played.frames + 1 };
        setSeen(found);
        frames?.push(found);
        // Without a graphics card a look is slow, and the screen has to go on.
        if (cost < SLOW_MS || frames || onSpots) next();
        else rest = window.setTimeout(next, cost);
      });
    };
    next();
    return () => {
      clearTimeout(rest);
      video.cancelVideoFrameCallback(request);
    };
  }

  function listenNotes() {
    let from = performance.now();
    let looking = 0;
    function advance(result: Record<string, unknown>) {
      const { string, fret, finger } = target();
      results.push({ string, fret, finger, ...result });
      frames = null;
      setWrong(null);
      if (index() + 1 >= targets.length) return void finish(true);
      setIndex(index() + 1);
      from = performance.now();
    }
    const expected = () => midiAt(instrument(), tuning(), target()) as number;
    const timer = setInterval(() => {
      if (looking) return;
      const rest = HOLD_MS - (performance.now() - from);
      setLeft(Math.max(1, Math.ceil(rest / 1000)));
      if (rest < LOOK_MS) frames ??= [];
      if (rest > 0 || (!frames?.length && rest > -LATE_MS)) return;
      // Nothing sounded: the note is the one that was asked for.
      const result = judge(target(), expected(), frames ?? []);
      advance({ at: round(input.now(), 2), heard: false, ...result });
    }, 100);
    const stop = input.onNote(({ hz, attack }) => {
      if (looking) return;
      const midi = Math.round(hzToMidi(hz, tuning().a4Hz));
      if (midi !== expected()) return void setWrong(midi);
      setWrong(null);
      frames = [];
      const until = performance.now() + LOOK_MS + LATE_MS;
      const decide = () => {
        if (!frames?.length && performance.now() < until) {
          looking = window.setTimeout(decide, 100);
          return;
        }
        looking = 0;
        const result = judge(target(), midi, frames ?? []);
        advance({ at: round(attack, 2), heard: true, ...result });
      };
      looking = window.setTimeout(decide, LOOK_MS);
    });
    return () => {
      clearInterval(timer);
      clearTimeout(looking);
      stop();
    };
  }

  function judge(expected: Target, midi: number, all: readonly (Tips | null)[]) {
    const at = neck();
    if (!at) return {};
    const { view, marks } = at;
    const inFrames = all.filter((tips) => tips !== null);
    const corners = MARKS.map((each) => [round(marks[each].x, 4), round(marks[each].y, 4)]);
    if (inFrames.length === 0) {
      return { frames: all.length, seen: 0, found: null, neck: corners };
    }
    const middle = middleTips(inFrames);
    const places: Position[] = positionsOf(instrument(), tuning(), midi);
    const touch = findTouch(view, inFrames, places);
    const spot = view.spotOf(middle[expected.finger - 1] as Point);
    return {
      frames: all.length,
      seen: inFrames.length,
      neck: corners,
      found: touch && [touch.string, touch.fret, touch.finger],
      sure: touch?.isSure,
      // Where the camera saw the finger that was asked for.
      spot: [round(spot.fret, 2), round(spot.string, 2)],
      tips: middle.map(({ x, y }) => [round(x, 4), round(y, 4)]),
    };
  }

  function report() {
    const right = (at: number, of: (each: Target) => number, among = results) =>
      among.filter(
        ({ found, string, fret, finger }) =>
          (found as number[] | null | undefined)?.[at] ===
          of({ string, fret, finger } as unknown as Target),
      ).length;
    const all = results.length;
    const sure = results.filter((each) => each.sure);
    return {
      shown: `${all}/${targets.length}`,
      heard: results.filter(({ heard }) => heard).length,
      withHand: results.filter((each) => Number(each.seen) > 0).length,
      stringRight: `${right(0, (each) => each.string)}/${all}`,
      fretRight: `${right(1, (each) => each.fret)}/${all}`,
      fingerRight: `${right(2, (each) => each.finger)}/${all}`,
      fingerSure: `${right(2, (each) => each.finger, sure)}/${sure.length}`,
      ...cameraReport(),
      fps: round((1000 * played.frames) / Math.max(1, played.to - played.from), 1),
      notes: results,
    };
  }

  const cameraReport = () => ({
    engine: hands?.engine,
    video: `${size().width}x${size().height}`,
    camera: camera?.label,
    lookMs: [percentile(costs, 0.5), percentile(costs, 0.95)],
    videoFrom: round(videoFrom, 2),
    neck: isMarked ? "marked" : "found",
    neckSeen: `${necksFound}/${neckCosts.length}`,
    neckMs: [percentile(neckCosts, 0.5), percentile(neckCosts, 0.95)],
  });

  async function endRecording() {
    if (recorder && recorder.state !== "inactive") {
      const stopped = new Promise((resolve) => recorder?.addEventListener("stop", resolve));
      recorder.stop();
      await stopped;
    }
    return chunks.length > 0 ? new Blob(chunks, { type: recorder?.mimeType ?? "" }) : null;
  }

  async function finish(complete: boolean) {
    cancel();
    stopWatching();
    cancel = () => {};
    const started = isStarted();
    const film = await endRecording();
    if (gone) return;
    if (complete) props.onFinish(report(), film);
    else props.onStop(started ? report() : null, film);
  }

  const isStarted = () => phase() === "playing" || phase() === "paused";
  const askedMark = () => t().marks[MARKS[points().length] ?? "nutLow"];
  const hint = () => {
    if (phase() === "paused") return t().pausedHint;
    if (bad()) return t().marksWrong;
    const heard = wrong();
    if (heard !== null) {
      const asked = midiAt(instrument(), tuning(), target()) ?? heard;
      return t().playedInstead(noteName(heard), noteName(asked));
    }
    const seconds = left();
    return seconds === null ? "\u00a0" : t().seconds(seconds);
  };
  const x = (at: number) => at * size().width;
  const y = (at: number) => at * size().height;
  const line = (from: { fret: number; string: number }, to: { fret: number; string: number }) => {
    const view = neck()?.view;
    if (!view) return null;
    const a = view.pointOf(from);
    const b = view.pointOf(to);
    return <line x1={x(a.x)} y1={y(a.y)} x2={x(b.x)} y2={y(b.y)} />;
  };
  const isPhoto = () => phase() === "marking" || phase() === "checking";
  void open(settings.cameraId);

  return (
    <main class="stage" classList={{ mistake: wrong() !== null, resting: phase() === "paused" }}>
      <header>
        <span>{isStarted() ? t().step(index() + 1, targets.length) : ""}</span>
        <div class="buttons">
          <Show when={isStarted()}>
            <IconButton
              icon={phase() === "paused" ? "start" : "pause"}
              label={phase() === "paused" ? t().resume : t().pause}
              onClick={toggle}
            />
          </Show>
          <IconButton icon="close" label={t().stop} onClick={() => finish(false)} />
        </div>
      </header>
      <section class="prompt camera-trial" aria-live="polite">
        <Show when={phase() === "opening"}>
          <h1 class="small">{t().openingCamera}</h1>
        </Show>
        <Show when={phase() === "failed"}>
          <h1 class="small">{error()}</h1>
          <button type="button" onClick={() => open(settings.cameraId)}>
            {t().again}
          </button>
        </Show>
        <Show when={phase() === "looking"}>
          <h1 class="small">{t().showNeck}</h1>
          <button type="button" onClick={frame}>
            {t().markNeck}
          </button>
        </Show>
        <Show when={phase() === "framing"}>
          <h1 class="small">{t().frameNeck}</h1>
          <button type="button" disabled={left() !== null} onClick={() => startTimer()}>
            {t().photoIn(PHOTO_SECONDS)}
          </button>
        </Show>
        <Show when={phase() === "marking"}>
          <h1 class="small">{askedMark()}</h1>
        </Show>
        <Show when={phase() === "checking"}>
          <h1 class="small">{t().marksCheck}</h1>
          <div class="toggles">
            <button type="button" class="primary" onClick={play}>
              {t().marksRight}
            </button>
            <button type="button" onClick={frame}>
              {t().marksAgain}
            </button>
          </div>
        </Show>
        <Show when={isStarted()}>
          <p class="string-name">{stringName(target().string)}</p>
          <h1 class="asked">
            {t().fret(target().fret)} · {t().finger(target().finger)}
          </h1>
          <Neck at={[target()]} />
        </Show>
        <p class="feedback">{hint()}</p>
        <div
          class="view"
          classList={{ little: isStarted(), photo: isPhoto() }}
          hidden={phase() === "opening" || phase() === "failed"}
          style={{ "--ratio": size().width / size().height }}
        >
          <div hidden={isPhoto()}>{video}</div>
          <div hidden={!isPhoto()}>{photo}</div>
          <svg
            viewBox={`0 0 ${size().width} ${size().height}`}
            classList={{ marking: phase() === "marking" }}
            aria-hidden="true"
            onClick={mark}
          >
            <Show when={neck()}>
              <For each={FRETS}>
                {(fret) => line({ fret, string: 0 }, { fret, string: tuning().strings.length - 1 })}
              </For>
              <For each={tuning().strings}>
                {(_, string) => line({ fret: 0, string: string() }, { fret: 12, string: string() })}
              </For>
            </Show>
            <Show when={phase() === "marking"}>
              <For each={points()}>
                {(point) => <circle cx={x(point.x)} cy={y(point.y)} r={size().width / 160} />}
              </For>
            </Show>
            <Show when={phase() === "playing"}>
              <For each={seen()}>
                {(tip) => <circle cx={x(tip.x)} cy={y(tip.y)} r={size().width / 80} />}
              </For>
            </Show>
          </svg>
        </div>
        <Show when={(phase() === "looking" || phase() === "framing") && cameras().length > 1}>
          <label>
            {t().camera}
            <select onChange={(event) => open(event.currentTarget.value)}>
              <For each={cameras()}>
                {({ deviceId, label }) => (
                  <option value={deviceId} selected={deviceId === camera?.deviceId}>
                    {label}
                  </option>
                )}
              </For>
            </select>
          </label>
        </Show>
      </section>
    </main>
  );
}
