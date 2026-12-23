import { findNeck } from "./neck-finder.ts";
import type { NeckAnswer, NeckRequest } from "./neck-watch.ts";

let canvas: OffscreenCanvas | null = null;

self.onmessage = ({ data }: MessageEvent<NeckRequest>) => {
  const { frame, strings, frets } = data;
  const from = performance.now();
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
    const at = 4 * i;
    light[i] =
      0.299 * (colors[at] ?? 0) + 0.587 * (colors[at + 1] ?? 0) + 0.114 * (colors[at + 2] ?? 0);
  }
  const neck = findNeck({ width, height, data: light }, strings, frets);
  const answer: NeckAnswer = { neck, ms: performance.now() - from };
  self.postMessage(answer);
};
