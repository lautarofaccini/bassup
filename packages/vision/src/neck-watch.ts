import type { NeckMarks } from "./neck-view.ts";

export interface NeckRequest {
  readonly frame: ImageBitmap;
  readonly strings: number;
  readonly frets: number;
  /** Seconds. */
  readonly at: number;
}

export interface NeckAnswer {
  readonly marks: NeckMarks | null;
  readonly ms: number;
}

/** The finder knows the size of things in pictures of this width. */
const WIDTH = 1280;
/** The hands need the processor too. */
const REST_MS = 40;
/** Looks for the neck over and over, without stopping the page. */
export function watchNeck(
  video: HTMLVideoElement,
  strings: number,
  frets: number,
  /** Null when it is not in sight. */
  onLook: (marks: NeckMarks | null, ms: number) => void,
): () => void {
  const worker = new Worker(new URL("./neck-worker.ts", import.meta.url), { type: "module" });
  let isClosed = false;
  let timer = 0;
  async function ask() {
    // The camera is starting, or the app is out of sight.
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return rest();
    try {
      const frame = await createImageBitmap(video, {
        resizeWidth: WIDTH,
        resizeHeight: Math.round((WIDTH * video.videoHeight) / video.videoWidth),
      });
      if (isClosed) return frame.close();
      const request: NeckRequest = { frame, strings, frets, at: performance.now() / 1000 };
      worker.postMessage(request, [frame]);
    } catch (error) {
      // The camera may have changed in between.
      console.warn(error);
      if (!isClosed) rest();
    }
  }
  const rest = () => {
    timer = window.setTimeout(ask, REST_MS);
  };
  worker.onmessage = ({ data: { marks, ms } }: MessageEvent<NeckAnswer>) => {
    if (isClosed) return;
    onLook(marks, ms);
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
