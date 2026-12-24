import { createNeckTracker } from "./neck-track.ts";
import type { NeckAnswer, NeckRequest } from "./neck-watch.ts";

let canvas: OffscreenCanvas | null = null;
let track: ReturnType<typeof createNeckTracker> | null = null;

self.onmessage = ({ data }: MessageEvent<NeckRequest>) => {
  const { frame, strings, frets, at } = data;
  const started = performance.now();
  const { width, height } = frame;
  if (canvas?.width !== width || canvas.height !== height) {
    canvas = new OffscreenCanvas(width, height);
  }
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context?.drawImage(frame, 0, 0);
  frame.close();
  const colors = context?.getImageData(0, 0, width, height).data ?? new Uint8ClampedArray();
  const light = new Uint8Array(width * height);
  for (let i = 0; i < light.length; i++) {
    const from = 4 * i;
    light[i] =
      0.299 * (colors[from] ?? 0) +
      0.587 * (colors[from + 1] ?? 0) +
      0.114 * (colors[from + 2] ?? 0);
  }
  // Each worker looks for the neck of one instrument.
  track ??= createNeckTracker(strings, frets);
  const marks = track({ width, height, data: light }, at);
  const answer: NeckAnswer = { marks, ms: performance.now() - started };
  self.postMessage(answer);
};
