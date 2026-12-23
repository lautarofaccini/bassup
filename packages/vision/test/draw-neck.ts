import { along, createNeckView, type NeckMarks, type Picture } from "../src/index.ts";

/** Draws a neck with its wires, strings and dots, in shades of gray. */
export function drawNeck(marks: NeckMarks, strings: number, frets = 20): Picture {
  const width = 1280;
  const height = 720;
  const view = createNeckView(marks, strings);
  if (!view) throw new Error("Not a neck");
  const last = strings - 1;
  const data = new Uint8Array(width * height).fill(150);
  // Distance to each thing, in pixels: how many frets or strings one pixel is.
  const spots = Array.from({ length: width * height }, (_, i) =>
    view.spotOf({ x: (i % width) / width, y: Math.floor(i / width) / height }),
  );
  const end = along(frets) + 0.02;
  for (const [i, { fret, string }] of spots.entries()) {
    const u = along(fret);
    if (!(u > -0.005 && u < end && string > -0.4 && string < last + 0.4)) continue;
    const next = spots[i + 1] ?? { fret, string };
    const below = spots[i + width] ?? { fret, string };
    const perFret = Math.hypot(next.fret - fret, below.fret - fret);
    const perString = Math.hypot(next.string - string, below.string - string);
    const wire = Math.abs(fret - Math.round(fret)) / perFret;
    const near = Math.min(last, Math.max(0, Math.round(string)));
    const line = Math.abs(string - near) / perString;
    data[i] = 50;
    if (fret < frets + 0.5 && wire < 1.3) data[i] = 170;
    if (line < 1) data[i] = 160;
  }
  const dot = (fret: number, string: number) => {
    const middle = view.pointOf({ fret: 12 * -Math.log2(1 - middleOf(fret) / 2), string });
    const [cx, cy] = [middle.x * width, middle.y * height];
    for (let y = Math.floor(cy - 4); y <= cy + 4; y++) {
      for (let x = Math.floor(cx - 4); x <= cx + 4; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        if (Math.hypot(x - cx, y - cy) < 3.5) data[y * width + x] = 235;
      }
    }
  };
  for (const fret of [3, 5, 7, 9, 15, 17, 19]) dot(fret, last / 2);
  for (const side of [-1, 1]) dot(12, last / 2 + (side * last) / 3);
  return { width, height, data };
}

const middleOf = (fret: number) => (along(fret - 1) + along(fret)) / 2;
