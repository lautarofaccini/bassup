import type { Position } from "@bassup/core";
import {
  createNeckView,
  type HandsFrame,
  type NeckMarks,
  type NeckView,
  openCamera,
  openHands,
  type Tips,
  type Touch,
  touchOf,
  watchNeck,
} from "@bassup/vision";
import modelUrl from "@bassup/vision/hand.task?url&no-inline";
import loaderUrl from "@mediapipe/tasks-vision/vision_wasm_internal.js?url&no-inline";
import wasmUrl from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url&no-inline";
import { createSignal } from "solid-js";
import { instrument, setSettings, settings, tuning } from "./settings.ts";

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

/** When the finger is on its place around a pluck, in seconds. The pictures come late. */
const FROM = 0.02;
export const TO = 0.28;
/** Farther than this from the place, in frets, it is a guess. */
const NEAR = 1;
/** A look that takes longer than this is followed by a rest just as long, in milliseconds. */
const SLOW_MS = 60;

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
  let view: NeckView | null = null;
  let seen: HandsFrame[] = [];
  let closed = false;
  const cleanups: (() => void)[] = [];
  function close() {
    closed = true;
    for (const each of cleanups.splice(0)) each();
  }

  async function open() {
    const camera = await openCamera(settings.cameraId);
    cleanups.push(() => camera.close());
    if (closed) return close();
    if (settings.cameraId) setSettings("cameraId", camera.deviceId);
    video.srcObject = camera.stream;
    await video.play();
    const finder = await openHands({ ...HANDS, hands });
    cleanups.push(() => finder.close());
    if (closed) return close();
    setState("looking");
    const strings = tuning().strings.length;
    cleanups.push(
      watchNeck(video, strings, instrument().frets, (found) => {
        view = found && createNeckView(found, strings);
        setMarks(view && found);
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
          seen.push({ at, hands: found.map((tips) => tips.map((tip) => current.spotOf(tip))) });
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
  open().catch((cause) => {
    close();
    console.warn(cause); // The practice goes on by ear.
    setError((cause as Error).name);
    setState("failed");
  });

  const frames = (from: number) => seen.filter(({ at }) => at >= from);
  return {
    video,
    state,
    marks,
    error,
    frames,
    touch(attack, places) {
      const spots = frames(attack + FROM)
        .filter(({ at }) => at <= attack + TO)
        .flatMap(({ hands: [hand] }) => (hand ? [hand] : []));
      const touch = touchOf(spots, places);
      return touch && touch.distance <= NEAR ? touch : null;
    },
    close,
  };
}
