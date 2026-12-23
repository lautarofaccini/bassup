import type { FoundNeck } from "./neck-finder.ts";
import type { NeckMarks } from "./neck-view.ts";

export interface NeckRequest {
  readonly frame: ImageBitmap;
  readonly strings: number;
  readonly frets: number;
}

export interface NeckAnswer {
  readonly neck: FoundNeck | null;
  readonly ms: number;
}

/** The finder knows the size of things in pictures of this width. */
const WIDTH = 1280;
/** The neck moves slowly, and the hands need the processor more. */
const REST_MS = 150;
/** Farther than this from the last place, it has to be seen there twice. */
const JUMP = 0.04;

const CORNERS = ["nutLow", "nutHigh", "twelveLow", "twelveHigh"] as const;
const isNear = (a: NeckMarks, b: NeckMarks) =>
  CORNERS.every(
    (corner) => Math.hypot(a[corner].x - b[corner].x, a[corner].y - b[corner].y) < JUMP,
  );

/** One wrong picture does not move the neck. */
export function createSteadyNeck() {
  let current: NeckMarks | null = null;
  let last: NeckMarks | null = null;
  return (marks: NeckMarks | null): NeckMarks | null => {
    const isSure = marks && [current, last].some((known) => known && isNear(known, marks));
    last = marks;
    if (!isSure) return null;
    current = marks;
    return marks;
  };
}

/** Looks for the neck over and over, without stopping the page. */
export function watchNeck(
  video: HTMLVideoElement,
  strings: number,
  frets: number,
  /** Null when it is not in sight or it is not sure. */
  onLook: (marks: NeckMarks | null, ms: number) => void,
): () => void {
  const worker = new Worker(new URL("./neck-worker.ts", import.meta.url), { type: "module" });
  const steady = createSteadyNeck();
  let isClosed = false;
  let timer = 0;
  async function ask() {
    try {
      const frame = await createImageBitmap(video, {
        resizeWidth: WIDTH,
        resizeHeight: Math.round((WIDTH * video.videoHeight) / video.videoWidth),
      });
      if (isClosed) return frame.close();
      const request: NeckRequest = { frame, strings, frets };
      worker.postMessage(request, [frame]);
    } catch (error) {
      // Without a picture yet, as when the camera is changing.
      console.warn(error);
      if (!isClosed) rest();
    }
  }
  const rest = () => {
    timer = window.setTimeout(ask, REST_MS);
  };
  worker.onmessage = ({ data: { neck, ms } }: MessageEvent<NeckAnswer>) => {
    if (isClosed) return;
    onLook(steady(neck?.marks ?? null), ms);
    if (!isClosed) rest();
  };
  worker.onerror = (error) => console.error(error);
  void ask();
  return () => {
    isClosed = true;
    clearTimeout(timer);
    worker.terminate();
  };
}
