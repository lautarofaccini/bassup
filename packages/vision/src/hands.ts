import type { HandLandmarker } from "@mediapipe/tasks-vision";
import type { NeckMarks, Point, Tips } from "./neck-view.ts";

export interface HandsOptions {
  readonly loaderUrl: string;
  readonly wasmUrl: string;
  readonly modelUrl: string;
  /** Two are slower: the model looks for the missing one in every picture. */
  readonly hands: 1 | 2;
}

export interface Hands {
  readonly engine: "GPU" | "CPU";
  /** Fingertips of the hands on the neck, from 0 to 1 of the picture. Blocks while it looks. */
  find(video: HTMLVideoElement, neck: NeckMarks, ms: number): Tips[];
  close(): void;
}

/** Index to little finger, in the 21 points of the model. */
const TIPS = [8, 12, 16, 20];

interface Joint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Angle in the middle of three joints, in degrees. */
function bendOf(a: Joint, middle: Joint, b: Joint): number {
  const u = [a.x - middle.x, a.y - middle.y, a.z - middle.z] as const;
  const v = [b.x - middle.x, b.y - middle.y, b.z - middle.z] as const;
  const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const cos = dot / (Math.hypot(...u) * Math.hypot(...v));
  return (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
}

/** Side of the picture of the neck that the model sees. */
const SIDE = 768;
/** Room around the neck, in distances from the nut to fret 12. */
const ROOM = 1.3;

/**
 * Turns the picture so that the neck is upright, and fills the canvas with it. The
 * model misses many hands that lie on their side, and the plucking hand is left out.
 */
function drawNeck(context: CanvasRenderingContext2D, video: HTMLVideoElement, neck: NeckMarks) {
  const { videoWidth: width, videoHeight: height } = video;
  const between = (a: Point, b: Point) => ({
    x: ((a.x + b.x) / 2) * width,
    y: ((a.y + b.y) / 2) * height,
  });
  const nut = between(neck.nutLow, neck.nutHigh);
  const twelve = between(neck.twelveLow, neck.twelveHigh);
  const scale = SIDE / (ROOM * Math.hypot(nut.x - twelve.x, nut.y - twelve.y));
  context.resetTransform();
  context.fillRect(0, 0, SIDE, SIDE);
  context.translate(SIDE / 2, SIDE / 2);
  context.scale(scale, scale);
  context.rotate(-Math.PI / 2 - Math.atan2(nut.y - twelve.y, nut.x - twelve.x));
  context.translate(-(nut.x + twelve.x) / 2, -(nut.y + twelve.y) / 2);
  context.drawImage(video, 0, 0);
  const back = context.getTransform().inverse();
  return ({ x, y }: Point): Point => {
    const point = back.transformPoint({ x: x * SIDE, y: y * SIDE });
    return { x: point.x / width, y: point.y / height };
  };
}

export async function openHands(options: HandsOptions): Promise<Hands> {
  // Only who uses the camera loads it.
  const { HandLandmarker: Landmarker } = await import("@mediapipe/tasks-vision");
  const create = (delegate: "GPU" | "CPU") =>
    Landmarker.createFromOptions(
      { wasmLoaderPath: options.loaderUrl, wasmBinaryPath: options.wasmUrl },
      {
        baseOptions: { modelAssetPath: options.modelUrl, delegate },
        runningMode: "VIDEO",
        numHands: options.hands,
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
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = SIDE;
  const context = canvas.getContext("2d") as CanvasRenderingContext2D;
  // The first look compiles the model and takes long.
  landmarker.detectForVideo(canvas, performance.now());
  return {
    engine,
    find: (video, neck, ms) => {
      const toPicture = drawNeck(context, video, neck);
      const { landmarks, worldLandmarks } = landmarker.detectForVideo(canvas, ms);
      return landmarks.map((points, hand) => {
        const joints = worldLandmarks[hand] ?? points;
        return TIPS.map((tip) => {
          // Before each tip go the knuckle, the middle joint and the last one.
          const [knuckle, middle, last] = joints.slice(tip - 3, tip) as unknown as readonly [
            Joint,
            Joint,
            Joint,
          ];
          return { ...toPicture(points[tip] as Point), bend: bendOf(knuckle, middle, last) };
        });
      });
    },
    close: () => landmarker.close(),
  };
}
