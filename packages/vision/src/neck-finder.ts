import { along, type NeckMarks, type Point, solve, TAPER } from "./neck-view.ts";

/** Brightness of each pixel, row by row. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface FoundNeck {
  readonly marks: NeckMarks;
  /** Part of the wires and strings that are where they should be, from 0 to 1. */
  readonly quality: number;
  /** The quality and what the dots say. A neck gives 1.2 to 2.2, and a wrong place less than 0.9. */
  readonly score: number;
}

/** A place of a wire or a string, and another on the same line. */
interface Feature {
  readonly u: number;
  /** In strings, from the middle of the neck. */
  readonly v: number;
  readonly along: readonly [number, number];
  /** The next line like this one: closer to it, it could be the wrong one. */
  readonly next: readonly [number, number];
}

/** How much brighter than its sides a wire or a string is. */
const CONTRAST = 6;
/** Half the width of a line and its shine, in widths of the picture. */
const HALF_LINE = 3 / 1280;
/** Part of the way to the next line where this one is searched. */
const SEARCH = 0.42;
/** Good match, in widths of the picture. */
const CLOSE = 2 / 1280;
/** Times that a place is made better: a few to choose it, and more for the best one. */
const FEW_ROUNDS = 6;
const MORE_ROUNDS = 10;

function featuresOf(strings: number, frets: number): Feature[] {
  const features: Feature[] = [];
  const edge = (strings - 1) / 2;
  for (let fret = 0; fret <= frets; fret++) {
    // Between the strings, which would hide the wire.
    for (let v = 0.5 - edge; v < edge; v++) {
      const u = along(fret);
      features.push({ u, v, along: [u, v + 0.3], next: [along(fret + 1), v] });
    }
  }
  for (let fret = 0; fret < frets; fret++) {
    const u = (along(fret) + along(fret + 1)) / 2;
    for (let v = -edge; v <= edge; v++) {
      features.push({ u, v, along: [u + 0.02, v], next: [u, v < edge ? v + 1 : v - 1] });
    }
  }
  return features;
}

/** Frets with one dot in the middle. All wires look alike: the dots tell which is which. */
const DOTS = [3, 5, 7, 9, 15, 17, 19, 21];
/** With one dot on each side. */
const DOUBLE_DOT = 12;
/** Distance from the middle of a dot to the wood around it. */
const AROUND_DOT = 7 / 1280;
/** How much brighter than the wood a dot is. */
const DOT_CONTRAST = 14;
/** A dot this near its place is the one. */
const DOT_CLOSE = 5 / 1280;
/** What a dot that should be in sight and is not takes away: a hand may be over it. */
const HIDDEN = 0.35;
/** Fewer could be in a line by chance. */
const MIN_DOTS = 4;
/** Roundest places that are considered. */
const MAX_DOTS = 50;
/** From the nut to fret 12, in widths of the picture. */
const SHORTEST = 0.2;
const LONGEST = 1.2;
/** From the middle to one of the two dots, in distances from the nut to fret 12. */
const DOT_SIDE = 0.038;
/** Height over width of the line of the neck. */
const STEEPEST = 1.7;
/** How much one end of the neck looks nearer than the other. */
const TILT = 0.45;
/** Best places that are looked at closely. */
const CANDIDATES = 8;

interface Dot extends Point {
  /** How much it stands out, against the clearest ones: 0 to 1. */
  readonly value: number;
}

/** Small round bright places over something dark, both axes in widths of the picture. */
function dotsIn({ width, height, data }: Picture): Dot[] {
  const reach = Math.max(3, Math.round(AROUND_DOT * width));
  const slant = Math.ceil(0.7 * reach);
  // Each direction, on both sides.
  const sides = Array.from({ length: 8 }, (_, i) => {
    const angle = (Math.PI * i) / 8;
    const x = Math.round(reach * Math.cos(angle));
    return Math.round(reach * Math.sin(angle)) * width + x;
  });
  const inner = Math.max(1, Math.round(reach / 3));
  const disc: number[] = [];
  for (let y = -inner; y <= inner; y++) {
    for (let x = -inner; x <= inner; x++) {
      if (Math.hypot(x, y) <= inner + 0.3) disc.push(y * width + x);
    }
  }
  const stands = new Float32Array(data.length);
  for (let y = reach; y < height - reach; y++) {
    for (let x = reach; x < width - reach; x++) {
      const at = y * width + x;
      if ((data[at] ?? 0) - Math.min(data[at + reach] ?? 0, data[at - reach] ?? 0) < DOT_CONTRAST)
        continue;
      let here = 0;
      for (const by of disc) here += data[at + by] ?? 0;
      here /= disc.length;
      // A string or a wire goes on in some direction. Around a dot all of them are darker.
      let least = Number.POSITIVE_INFINITY;
      for (const by of sides) {
        least = Math.min(least, here - Math.max(data[at + by] ?? 0, data[at - by] ?? 0));
        if (least < DOT_CONTRAST) break;
      }
      if (least >= DOT_CONTRAST) stands[at] = least;
    }
  }
  const found: { x: number; y: number; value: number }[] = [];
  for (let y = reach; y < height - reach; y++) {
    for (let x = reach; x < width - reach; x++) {
      const value = stands[y * width + x] ?? 0;
      if (value === 0) continue;
      let isTop = true;
      for (let dy = -slant; dy <= slant && isTop; dy++) {
        for (let dx = -slant; dx <= slant; dx++) {
          const other = stands[(y + dy) * width + x + dx] ?? 0;
          if (other > value || (other === value && (dy < 0 || (dy === 0 && dx < 0)))) {
            isTop = false;
            break;
          }
        }
      }
      if (isTop) found.push({ x: x / width, y: y / width, value });
    }
  }
  found.sort((a, b) => b.value - a.value);
  const clear = found[Math.min(5, found.length - 1)]?.value ?? 1;
  return found
    .slice(0, MAX_DOTS)
    .map(({ x, y, value }) => ({ x, y, value: Math.min(1, value / clear) }));
}

/** Line along the middle of the neck, and how wide the neck is on it. */
interface Axis {
  readonly from: Point;
  readonly to: Point;
  /** From the middle to the dot of the highest strings on the double dots, if they are seen. */
  readonly side: Point | null;
  readonly score: number;
}

/** Position over the line of something at `u`: (a·u + b) / (c·u + 1). */
type Scale = readonly [number, number, number];
const placeOn = ([a, b, c]: Scale, u: number) => (a * u + b) / (c * u + 1);

/** Lines of dots spaced like the ones of a neck, the most complete first. */
function axesOf(dots: readonly Dot[], frets: number, ratio: number): Axis[] {
  const at = (fret: number) => (along(fret - 1) + along(fret)) / 2;
  const singles = DOTS.filter((fret) => fret <= frets).map(at);
  const double = at(DOUBLE_DOT);
  const axes: Axis[] = [];
  for (const [i, a] of dots.entries()) {
    for (const [j, b] of dots.entries()) {
      if (i === j) continue;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < SHORTEST / 4) continue;
      // Who plays holds the neck to one side, not up.
      if (Math.abs(b.y - a.y) > STEEPEST * Math.abs(b.x - a.x)) continue;
      const dx = (b.x - a.x) / length;
      const dy = (b.y - a.y) / length;
      const near = dots
        .filter((dot) => Math.abs((dot.x - a.x) * dy - (dot.y - a.y) * dx) < DOT_CLOSE)
        .map((dot) => ({ on: (dot.x - a.x) * dx + (dot.y - a.y) * dy, value: dot.value }));
      if (near.length < 3) continue;
      const point = (scale: Scale, u: number): Point => {
        const on = placeOn(scale, u);
        return { x: a.x + dx * on, y: a.y + dy * on };
      };
      const isInside = ({ x, y }: Point) =>
        x > DOT_CLOSE && y > DOT_CLOSE && x < 1 - DOT_CLOSE && y < ratio - DOT_CLOSE;
      // The pair is two of the dots, with another one between them.
      for (const { on: middle } of near) {
        if (middle <= DOT_CLOSE || middle >= length - DOT_CLOSE) continue;
        for (const [p, first] of singles.entries()) {
          for (const [q, second] of singles.entries()) {
            if (q <= p) continue;
            for (const [r, third] of singles.entries()) {
              if (r <= q) continue;
              const solved = solve([
                [first, 1, 0, 0],
                [second, 1, -middle * second, middle],
                [third, 1, -length * third, length],
              ]);
              if (!solved) continue;
              const scale = solved as [number, number, number];
              if (Math.abs(scale[2]) > TILT) continue;
              const size = placeOn(scale, 1) - placeOn(scale, 0);
              if (size < SHORTEST || size > LONGEST) continue;
              let score = 0;
              let count = 0;
              for (const u of singles) {
                const on = placeOn(scale, u);
                let best = 0;
                for (const dot of near) {
                  const off = Math.abs(dot.on - on) / DOT_CLOSE;
                  if (off < 1) best = Math.max(best, dot.value * (1 - 0.5 * off));
                }
                if (best > 0) count++;
                else if (isInside(point(scale, u))) best = -HIDDEN;
                score += best;
              }
              if (count < 3) continue;
              // Only one place of the neck has two dots, one on each side of the line.
              const center = point(scale, double);
              const usualSide = DOT_SIDE * size;
              let pair: Point | null = null;
              let paired = isInside(center) ? -2 * HIDDEN : 0;
              for (const dot of dots) {
                const ox = dot.x - center.x;
                const oy = dot.y - center.y;
                const away = Math.hypot(ox, oy);
                if (away < usualSide / 1.8 || away > usualSide * 1.8) continue;
                if (Math.abs(ox * dx + oy * dy) > 0.5 * away) continue;
                // The lowest string is the one closest to the face.
                if (oy <= 0) continue;
                for (const other of dots) {
                  const off =
                    Math.hypot(other.x - center.x + ox, other.y - center.y + oy) / (2 * DOT_CLOSE);
                  if (off >= 1) continue;
                  const total = (dot.value + other.value) * (1.5 - 0.5 * off);
                  if (total <= paired) continue;
                  paired = total;
                  pair = { x: (dot.x - other.x) / 2, y: (dot.y - other.y) / 2 };
                }
              }
              score += paired;
              if (count < MIN_DOTS && !pair) continue;
              axes.push({ from: point(scale, 0), to: point(scale, 1), side: pair, score });
            }
          }
        }
      }
    }
  }
  axes.sort((a, b) => b.score - a.score);
  // The same line comes from many pairs.
  const different: Axis[] = [];
  for (const axis of axes) {
    const isNew = different.every(
      ({ from, to }) =>
        Math.hypot(from.x - axis.from.x, from.y - axis.from.y) +
          Math.hypot(to.x - axis.to.x, to.y - axis.to.y) >
        4 * DOT_CLOSE,
    );
    if (isNew) different.push(axis);
    if (different.length >= CANDIDATES) break;
  }
  return different;
}

/** Perspective from the neck to the picture, and then the taper of the neck. */
type Shape = number[];

const project = (shape: Shape, u: number, v: number): Point => {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, i = 0, taper = 1] = shape;
  const y = v * (taper + (1 - taper) * u);
  const w = g * u + i * y + 1;
  return { x: (a * u + b * y + c) / w, y: (d * u + e * y + f) / w };
};

/** Shape with these ends, both axes in widths of the picture. */
function shapeOf(
  corners: readonly (readonly [number, number, Point])[],
  taper = TAPER,
): Shape | null {
  const solved = solve(
    corners.flatMap(([u, v, { x, y }]) => {
      const across = v * (taper + (1 - taper) * u);
      return [
        [u, across, 1, 0, 0, 0, -x * u, -x * across, x],
        [0, 0, 0, u, across, 1, -y * u, -y * across, y],
      ];
    }),
  );
  return solved && [...solved, taper];
}

/** Less than this is not a neck. A real one gives 0.7 or more, and noise 0.45. */
const FOUND = 0.6;
/** What the dots count, against the wires and strings. */
const DOT_VALUE = 0.15;
/** A dot is sure of its place. */
const DOT_WEIGHT = 6;
/** Most necks are close to the usual taper, so it needs reasons to change. */
const TAPER_WEIGHT = 0.002;
/** Without the two dots, the width of the neck is not known well at first. */
const WIDTHS = [0.8, 1, 1.25];

/** Makes a shape better with the lines and dots around it. */
function refine(
  { width, height, data }: Picture,
  start: Shape,
  features: readonly Feature[],
  singles: readonly number[],
  dots: readonly Dot[],
  rounds: number,
) {
  const shape = [...start];
  const light = (x: number, y: number) => {
    const px = x * width;
    const py = y * width;
    const left = Math.floor(px);
    const top = Math.floor(py);
    if (left < 0 || top < 0 || left >= width - 1 || top >= height - 1) return Number.NaN;
    const at = top * width + left;
    const fx = px - left;
    const fy = py - top;
    return (
      (1 - fy) * ((1 - fx) * (data[at] ?? 0) + fx * (data[at + 1] ?? 0)) +
      fy * ((1 - fx) * (data[at + width] ?? 0) + fx * (data[at + width + 1] ?? 0))
    );
  };
  let quality = 0;
  for (let round = 0; round < rounds; round++) {
    const rows = Array.from({ length: 9 }, () => new Array<number>(10).fill(0));
    /** Least squares over the numbers of the shape, for a move in one direction. */
    const pull = (u: number, v: number, nx: number, ny: number, by: number, weight: number) => {
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, i = 0, taper = 1] = shape;
      const y = v * (taper + (1 - taper) * u);
      const w = g * u + i * y + 1;
      const flat = (nx * (a * u + b * y + c) + ny * (d * u + e * y + f)) / w;
      const slope = [nx * u, nx * y, nx, ny * u, ny * y, ny, -flat * u, -flat * y];
      slope.push((nx * b + ny * e - flat * i) * v * (1 - u));
      for (const [j, value] of slope.entries()) {
        const row = rows[j] as number[];
        const scaled = (weight * value) / w;
        for (const [k, other] of slope.entries()) row[k] = (row[k] ?? 0) + (scaled * other) / w;
        row[9] = (row[9] ?? 0) + scaled * by;
      }
    };
    let found = 0;
    let visible = 0;
    // Each round trusts more what it has, and less what is far from it.
    const trust = Math.max(CLOSE, (12 / 1280) * 0.6 ** round);
    for (const { u, v, along: on, next } of features) {
      const p = project(shape, u, v);
      const q = project(shape, ...on);
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 1e-6 || Number.isNaN(light(p.x, p.y))) continue;
      const tx = (q.x - p.x) / length;
      const ty = (q.y - p.y) / length;
      const nx = -ty;
      const ny = tx;
      const other = project(shape, ...next);
      const gap = Math.abs((other.x - p.x) * nx + (other.y - p.y) * ny);
      const radius = Math.min(SEARCH * gap, 2 * trust);
      const half = Math.min(HALF_LINE, gap / 4);
      visible++;
      const ridge = (s: number) => {
        let sum = 0;
        for (const t of [-half, 0, half]) {
          const x = p.x + nx * s + tx * t;
          const y = p.y + ny * s + ty * t;
          sum +=
            light(x, y) -
            Math.max(light(x + nx * half, y + ny * half), light(x - nx * half, y - ny * half));
        }
        return sum / 3;
      };
      let best = CONTRAST;
      let offset = Number.NaN;
      for (let s = -radius; s <= radius; s += 0.5 / width) {
        const value = ridge(s);
        if (value > best) {
          best = value;
          offset = s;
        }
      }
      if (Number.isNaN(offset)) continue;
      if (Math.abs(offset) < CLOSE) found++;
      pull(u, v, nx, ny, offset, 1 / (1 + (offset / trust) ** 2));
    }
    for (const u of singles) {
      const p = project(shape, u, 0);
      const reach = Math.max(DOT_CLOSE, trust);
      const near = dots.find(({ x, y }) => Math.hypot(x - p.x, y - p.y) < reach);
      if (!near) continue;
      pull(u, 0, 1, 0, near.x - p.x, DOT_WEIGHT * near.value);
      pull(u, 0, 0, 1, near.y - p.y, DOT_WEIGHT * near.value);
    }
    quality = visible > 0 ? found / visible : 0;
    if (found < 8) break;
    // Without enough lines in sight, it keeps the shape it had.
    for (const [i, row] of rows.entries()) row[i] = (row[i] ?? 0) * 1.001 + 1e-3;
    const last = rows[8] as number[];
    last[8] = (last[8] ?? 0) + TAPER_WEIGHT;
    last[9] = (last[9] ?? 0) + TAPER_WEIGHT * (TAPER - (shape[8] ?? TAPER));
    const change = solve(rows);
    if (!change) break;
    for (const [i, by] of change.entries()) shape[i] = (shape[i] ?? 0) + by;
  }
  return { shape, quality };
}

/**
 * How well the dots agree with a shape. One fret more or less looks the same to
 * the wires, so only the dots tell them apart.
 */
function dotScore(shape: Shape, frets: number, edge: number, ratio: number, dots: readonly Dot[]) {
  let score = 0;
  for (let fret = 1; fret <= frets; fret++) {
    const u = (along(fret - 1) + along(fret)) / 2;
    const isDouble = fret === DOUBLE_DOT;
    const isDot = isDouble || DOTS.includes(fret);
    for (const v of isDouble ? [(-2 * edge) / 3, (2 * edge) / 3] : [0]) {
      const { x, y } = project(shape, u, v);
      if (x < DOT_CLOSE || y < DOT_CLOSE || x > 1 - DOT_CLOSE || y > ratio - DOT_CLOSE) continue;
      let seen = 0;
      for (const dot of dots) {
        if (Math.hypot(dot.x - x, dot.y - y) < DOT_CLOSE) seen = Math.max(seen, dot.value);
      }
      if (isDot) score += seen || -HIDDEN;
      else score -= seen;
    }
  }
  return score;
}

/** Places of the single dots, in distances from the nut to fret 12. */
const singlesOf = (frets: number) =>
  DOTS.filter((fret) => fret <= frets).map((fret) => (along(fret - 1) + along(fret)) / 2);

/** Marks on the picture, from 0 to 1 on each axis. */
function marksOf(shape: Shape, edge: number, ratio: number): NeckMarks {
  const corner = (u: number, v: number): Point => {
    const { x, y } = project(shape, u, v);
    return { x, y: y / ratio };
  };
  return {
    nutLow: corner(0, -edge),
    nutHigh: corner(0, edge),
    twelveLow: corner(1, -edge),
    twelveHigh: corner(1, edge),
    taper: shape[8] ?? TAPER,
  };
}

/** Goes on from where the neck was a moment ago. Null when it is not around there. */
export function followNeck(
  picture: Picture,
  { nutLow, nutHigh, twelveLow, twelveHigh, taper = TAPER }: NeckMarks,
  strings: number,
  frets: number,
): FoundNeck | null {
  const ratio = picture.height / picture.width;
  const edge = (strings - 1) / 2;
  const flat = ({ x, y }: Point): Point => ({ x, y: y * ratio });
  const start = shapeOf(
    [
      [0, -edge, flat(nutLow)],
      [0, edge, flat(nutHigh)],
      [1, -edge, flat(twelveLow)],
      [1, edge, flat(twelveHigh)],
    ],
    taper,
  );
  if (!start) return null;
  const dots = dotsIn(picture);
  const { shape, quality } = refine(
    picture,
    start,
    featuresOf(strings, frets),
    singlesOf(frets),
    dots,
    FEW_ROUNDS,
  );
  const score = quality + DOT_VALUE * dotScore(shape, frets, edge, ratio, dots);
  return { marks: marksOf(shape, edge, ratio), quality, score };
}

/**
 * Looks for the neck in a picture: the dots tell where it is and which fret is
 * each one, and the wires and strings, the exact place. Null when there is none.
 */
export function findNeck(picture: Picture, strings: number, frets: number): FoundNeck | null {
  const ratio = picture.height / picture.width;
  const edge = (strings - 1) / 2;
  const features = featuresOf(strings, frets);
  const singles = singlesOf(frets);
  const dots = dotsIn(picture);
  let best: { shape: Shape; quality: number } | null = null;
  let most = Number.NEGATIVE_INFINITY;
  for (const { from, to, side } of axesOf(dots, frets, ratio)) {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    // Across the line, down.
    const down = dx > 0 ? 1 : -1;
    const sides = side
      ? [side]
      : WIDTHS.map((width) => ({
          x: -dy * down * DOT_SIDE * width,
          y: dx * down * DOT_SIDE * width,
        }));
    for (const { x, y } of sides) {
      const place = (at: Point, by: number): Point => ({ x: at.x + by * x, y: at.y + by * y });
      const start = shapeOf([
        [0, -edge, place(from, -1.5 * TAPER)],
        [0, edge, place(from, 1.5 * TAPER)],
        [1, -edge, place(to, -1.5)],
        [1, edge, place(to, 1.5)],
      ]);
      if (!start) continue;
      const tried = refine(picture, start, features, singles, dots, FEW_ROUNDS);
      const total = tried.quality + DOT_VALUE * dotScore(tried.shape, frets, edge, ratio, dots);
      if (total <= most) continue;
      most = total;
      best = tried;
    }
  }
  if (!best) return null;
  // Wires alone would also fit a neck that starts one or two frets away.
  const chosen = best.shape;
  let shape = chosen;
  let quality = 0;
  most = Number.NEGATIVE_INFINITY;
  for (const by of [0, -1, 1, -2, 2]) {
    const corners = [0, 12].flatMap((fret) =>
      [-edge, edge].map((v): [number, number, Point] => {
        const from = along(fret + by);
        const to = along(fret);
        const wide = (TAPER + (1 - TAPER) * to) / (TAPER + (1 - TAPER) * from);
        return [to, v, project(chosen, from, v * wide)];
      }),
    );
    const start = by === 0 ? chosen : shapeOf(corners);
    if (!start) continue;
    const tried = refine(picture, start, features, singles, dots, MORE_ROUNDS);
    const total = tried.quality + DOT_VALUE * dotScore(tried.shape, frets, edge, ratio, dots);
    if (total <= most) continue;
    most = total;
    ({ shape, quality } = tried);
  }
  if (quality < FOUND) return null;
  return { marks: marksOf(shape, edge, ratio), quality, score: most };
}
