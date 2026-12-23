import type { HandLandmarker } from "@mediapipe/tasks-vision";
import type { Point, Tips } from "./neck-view.ts";

export interface HandsOptions {
  readonly loaderUrl: string;
  readonly wasmUrl: string;
  readonly modelUrl: string;
}

export interface Hands {
  readonly engine: "GPU" | "CPU";
  /** Fingertips of each hand, from 0 to 1 of the picture. Blocks while it looks. */
  find(video: HTMLVideoElement, ms: number): Tips[];
  close(): void;
}

/** Index to little finger, in the 21 points of the model. */
const TIPS = [8, 12, 16, 20];
/** Both are in the picture. The one that presses is known by its place. */
const HANDS = 2;

export async function openHands(options: HandsOptions): Promise<Hands> {
  // Only who uses the camera loads it.
  const { HandLandmarker: Landmarker } = await import("@mediapipe/tasks-vision");
  const create = (delegate: "GPU" | "CPU") =>
    Landmarker.createFromOptions(
      { wasmLoaderPath: options.loaderUrl, wasmBinaryPath: options.wasmUrl },
      {
        baseOptions: { modelAssetPath: options.modelUrl, delegate },
        runningMode: "VIDEO",
        numHands: HANDS,
      },
    );
  let engine: Hands["engine"] = "GPU";
  let landmarker: HandLandmarker;
  try {
    landmarker = await create(engine);
  } catch (error) {
    console.warn(error);
    engine = "CPU";
    landmarker = await create(engine);
  }
  return {
    engine,
    find: (video, ms) =>
      landmarker
        .detectForVideo(video, ms)
        .landmarks.map((points) => TIPS.map((i) => points[i] as Point)),
    close: () => landmarker.close(),
  };
}
