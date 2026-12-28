import type { Position } from "@bassup/core";
import {
  type Camera,
  createNeckView,
  type HandsFrame,
  type NeckMarks,
  type NeckView,
  openCamera,
  openHands,
  type Tip,
  type Tips,
  type Touch,
  watchNeck,
} from "@bassup/vision";
import modelUrl from "@bassup/vision/hand.task?url&no-inline";
import { seePlace } from "@bassup/vision/move";
import loaderUrl from "@mediapipe/tasks-vision/vision_wasm_internal.js?url&no-inline";
import wasmUrl from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url&no-inline";
import { createSignal } from "solid-js";
import { chosenDevice } from "./devices.ts";
import { instrument, tuning } from "./settings.ts";

/** What the model needs to find hands. */
export const HANDS = { loaderUrl, wasmUrl, modelUrl };

/** Some other thing may look like a hand. */
export function isOnNeck(view: NeckView, tips: Tips): boolean {
  const near = tips.filter((tip) => {
    const { fret, string } = view.spotOf(tip);
    return fret > -2 && fret < 16 && string > -3 && string < tuning().strings.length + 2;
  });
  return near.length > 1;
}

/** A look that takes longer than this is followed by a rest just as long, in milliseconds. */
const SLOW_MS = 60;

/**
 * The hands hide the neck most of the time, and the player hardly moves: the last place where
 * it was is good for this long, in milliseconds.
 */
const NECK_KEPT = 20_000;

export type SightState = "opening" | "looking" | "ready" | "failed";

/** The camera while the player practises: it tells where each note was played. */
export interface Sight {
  readonly video: HTMLVideoElement;
  state(): SightState;
  marks(): NeckMarks | null;
  /** Name of the error, once it failed. */
  error(): string;
  /** Where a note was played. Null when the camera did not see it well. */
  touch(attack: number, places: readonly Position[]): Touch | null;
  /** What it saw since a moment of the input clock. */
  frames(from: number): HandsFrame[];
  close(): void;
}

/** `now` is the clock of the input. It keeps what it saw for `seconds`. */
export function openSight(now: () => number, seconds: number, hands: 1 | 2 = 1): Sight {
  const [state, setState] = createSignal<SightState>("opening");
  const [marks, setMarks] = createSignal<NeckMarks | null>(null);
  const [error, setError] = createSignal("");
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  // A browser pauses a video that leaves the page, and here it goes on when its picture is hidden.
  video.addEventListener("pause", () => {
    if (!closed && video.srcObject) video.play().catch(console.warn);
  });
  let view: NeckView | null = null;
  let seen: HandsFrame[] = [];
  let closed = false;
  const cleanups: (() => void)[] = [];
  function close() {
    closed = true;
    for (const each of cleanups.splice(0)) each();
  }

  let camera: Camera | null = null;
  /** The latest time that it was opened: what comes from another one is not wanted. */
  let turn = 0;
  function stopCamera() {
    turn++;
    camera?.close();
    camera = null;
  }
  cleanups.push(stopCamera);
  async function startCamera() {
    stopCamera();
    const mine = turn;
    const opened = await openCamera(await chosenDevice("camera"));
    if (closed || mine !== turn) return opened.close();
    camera = opened;
    // The system may take it, as during a call.
    for (const track of opened.stream.getVideoTracks()) {
      track.addEventListener("ended", () => {
        if (mine === turn && !document.hidden) startCamera().catch(fail);
      });
    }
    video.srcObject = opened.stream;
    await video.play();
  }
  /** A phone stops the camera of an app that is not in sight, and does not bring it back. */
  function follow() {
    if (document.hidden) stopCamera();
    else startCamera().catch(fail);
  }

  async function open() {
    await startCamera();
    if (closed) return;
    document.addEventListener("visibilitychange", follow);
    cleanups.push(() => document.removeEventListener("visibilitychange", follow));
    const finder = await openHands({ ...HANDS, hands });
    cleanups.push(() => finder.close());
    if (closed) return close();
    setState("looking");
    const strings = tuning().strings.length;
    let lastSeen = 0;
    cleanups.push(
      watchNeck(video, strings, instrument().frets, (found) => {
        const next = found && createNeckView(found, strings);
        const now = performance.now();
        if (next) {
          lastSeen = now;
          view = next;
          setMarks(found);
        } else if (view && now - lastSeen > NECK_KEPT) {
          view = null;
          setMarks(null);
        }
        setState(view ? "ready" : "looking");
      }),
    );
    let request = 0;
    let rest = 0;
    const next = () => {
      request = video.requestVideoFrameCallback(() => {
        const from = performance.now();
        const at = now();
        const around = marks();
        const current = view;
        if (current && around) {
          const found = finder.find(video, around, from).filter((tips) => isOnNeck(current, tips));
          const spotOf = (tip: Tip) => ({ ...current.spotOf(tip), bend: tip.bend });
          seen.push({ at, hands: found.map((tips) => tips.map(spotOf)) });
          if ((seen[0]?.at ?? at) < at - 2 * seconds) {
            seen = seen.filter((frame) => frame.at > at - seconds);
          }
        }
        const cost = performance.now() - from;
        // Without a graphics card a look is slow, and the screen has to go on.
        if (cost < SLOW_MS) next();
        else rest = window.setTimeout(next, cost);
      });
    };
    cleanups.push(() => {
      clearTimeout(rest);
      video.cancelVideoFrameCallback(request);
    });
    next();
  }
  function fail(cause: unknown) {
    // Leaving the app stops what was opening.
    if (closed || (cause as Error).name === "AbortError") return;
    close();
    console.warn(cause); // The practice goes on by ear.
    setError((cause as Error).name);
    setState("failed");
  }
  open().catch(fail);

  const frames = (from: number) => seen.filter(({ at }) => at >= from);
  return {
    video,
    state,
    marks,
    error,
    frames,
    touch: (attack, places) => seePlace(seen, attack, places),
    close,
  };
}
