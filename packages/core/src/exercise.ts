import { type ChordShape, type FittedChord, fitChord } from "./chords.ts";
import { type Instrument, midiAt, type Position, positionsOf, type Tuning } from "./instrument.ts";
import { type Answer, fretsFor, judge, type NeckOptions, neckQuestions } from "./neck-map.ts";
import { FOURTHS, neckRoute } from "./neck-route.ts";
import { isNatural, type PitchClass, pitchClassOf } from "./notation.ts";
import { inSequence, placeScale, type Reach, type Sequence } from "./scale-shapes.ts";
import type { Technique } from "./technique.ts";

/** What an exercise asks for. The content package has the list. */
export type ExerciseSpec =
  /** Any note, more often the ones that fail. */
  | { readonly kind: "random" }
  /** One note on every string. */
  | { readonly kind: "note" }
  /** The open strings, skipping some. */
  | { readonly kind: "openStrings" }
  /** The same pitch on two neighbor strings. */
  | { readonly kind: "unison" }
  /** The notes at each of these frets. */
  | { readonly kind: "frets"; readonly frets: readonly number[] }
  /** Fret by fret along each string. */
  | { readonly kind: "chromatic" }
  /** All twelve notes, jumping the same interval. */
  | { readonly kind: "cycle"; readonly semitones: number }
  /** One note many times, to keep the pulse. */
  | { readonly kind: "pulse"; readonly notes: number; readonly even?: boolean | undefined }
  /** One note with rests. Each figure has whole bars, like "x-x-xxx-". */
  | { readonly kind: "rhythm"; readonly figures: readonly string[] }
  /** A bass line over chords, or a tune, in every key. */
  | { readonly kind: "line"; readonly bars: readonly LineBar[] }
  /** One finger for each fret, crossing the strings from the lowest. */
  | {
      readonly kind: "fingers";
      /** Fingers in the order they play: 1 is the index. */
      readonly orders: readonly (readonly number[])[];
      /** Where the index goes. */
      readonly fret: number;
    }
  /** The four fingers in order, moving the hand along each string. */
  | { readonly kind: "shifts"; readonly frets: readonly number[] }
  /** A few notes again and again, some of them without plucking. */
  | { readonly kind: "legato"; readonly notes: readonly LegatoStep[] }
  /** Shapes of the hand: string by string to learn them, and then all at once. */
  | { readonly kind: "chords"; readonly shapes: readonly ChordShape[] }
  /** From one chord to the next, one for each bar. The figure is like "x-xx-xxx". */
  | {
      readonly kind: "changes";
      readonly progressions: readonly (readonly ChordShape[])[];
      readonly figure: string;
    }
  /** The strings of a chord one by one, while the hand holds it. One bar for each. */
  | {
      readonly kind: "arpeggios";
      readonly progressions: readonly (readonly ChordShape[])[];
      /** Which of its strings: 0 is the lowest, and -1 the highest. */
      readonly order: readonly number[];
    }
  /** The root is named and the rest only heard. */
  | { readonly kind: "ear"; readonly patterns: readonly Pattern[] }
  /** Names a note by its place from another. Any string and octave is right. */
  | { readonly kind: "theory"; readonly patterns: readonly Pattern[] }
  /** Scales, chords and intervals from a root that changes. */
  | {
      readonly kind: "pattern";
      readonly patterns: readonly Pattern[];
      /** Also goes back down to the root. */
      readonly back: boolean;
      /** Plays the root before each note. */
      readonly fromRoot: boolean;
      /** Further than an octave. */
      readonly reach?: Reach | undefined;
      /** Not one after the other. */
      readonly sequence?: Sequence | undefined;
    };

export interface LegatoStep {
  readonly fret: number;
  readonly finger: number;
  /** How the left hand gets there, or what it does with the note. */
  readonly how?: Technique | undefined;
}

export interface LineBar {
  /** Distance from the key to the root of the chord. */
  readonly root: number;
  /** What follows the name of the chord, as in "m7". Null when there is none. */
  readonly chord: string | null;
  /** Distance of each note to the root of the chord. Null when nothing starts. */
  readonly notes: readonly (number | null)[];
}

export interface Pattern {
  readonly id: string;
  /** Distance of each note to the root, going up. The root is not listed. */
  readonly semitones: readonly number[];
}

export interface Step {
  readonly pitchClass: PitchClass;
  /** String to play it on, or null for any. */
  readonly string: number | null;
  /** Exact pitch, or null for any octave. */
  readonly midi: number | null;
  /** Distance to the root of its pattern. */
  readonly semitones: number | null;
  readonly pattern: string | null;
  readonly root: PitchClass | null;
  /** The neck is shown while it is asked. */
  readonly guided: boolean;
  /** From memory, but right after seeing it: it does not tell whether it is known. */
  readonly rehearsal: boolean;
  /** From memory, while the rest of the lesson is not known: it is not enough to pass. */
  readonly partial: boolean;
  /** Place in the exercise, or null without an order. A lesson repeats some of them. */
  readonly index: number | null;
  /** What is shown from memory: the note, its degree or nothing. */
  readonly prompt: "note" | "degree" | "next" | "ear" | "theory" | "strum";
  /** Where to play it. */
  readonly at: readonly Position[];
  /** The rest of the shape, with its fingers when they are known. */
  readonly around: readonly (Position & { readonly finger?: number | null })[];
  /** Place in the figure, counting the rests. Null when there are none. */
  readonly slot: number | null;
  /** Chord it belongs to, without its root. */
  readonly chord: string | null;
  /** All its strings are played at once. */
  readonly shape: FittedChord | null;
  /** Whether the other strings of the shape keep ringing. */
  readonly rings: boolean;
  /** Finger that presses the string: 1 is the index. */
  readonly finger: number | null;
  /** What the left hand does instead of a plain note. */
  readonly how: Technique | null;
  readonly first: boolean;
  /** After the last one the strings have to be muted; before it, they do not. */
  readonly last: boolean;
}

const DEGREES = ["1", "b2", "2", "b3", "3", "4", "b5", "5", "b6", "6", "b7", "7"];

/** Name of a distance to the root, as in "b3". The octave is 8. */
export const degreeName = (semitones: number): string =>
  semitones > 0 && semitones % 12 === 0 ? "8" : (DEGREES[((semitones % 12) + 12) % 12] ?? "");

type Draft = Partial<Step> & Pick<Step, "pitchClass">;

const step = (draft: Draft): Step => ({
  string: null,
  rehearsal: false,
  partial: false,
  index: null,
  midi: null,
  semitones: null,
  pattern: null,
  root: null,
  guided: false,
  prompt: "note",
  at: [],
  around: [],
  slot: null,
  chord: null,
  shape: null,
  rings: false,
  finger: null,
  how: null,
  first: true,
  last: true,
  ...draft,
});

/** Notes played in a row: with help first and then from memory. */
const run = (drafts: readonly Draft[]): Step[] =>
  [true, false].flatMap((guided) =>
    drafts.map((draft, i) =>
      step({ ...draft, guided, first: i === 0, last: i === drafts.length - 1 }),
    ),
  );

/** Times in a row the same interval may be asked. */
const EAR_REPEATS = 3;
/** Laps around the roots before an ear exercise starts over. */
const EAR_LAPS = 6;

/** Theory questions shown before asking for them from memory. */
const THEORY_AT_ONCE = 4;

const FINGERS = 4;
/** Times that a legato goes on each string. */
const LEGATO_TIMES = 4;
/** Only the thinnest strings bend easily. */
const BENDING_STRINGS = 2;
/** A longer line is learned in parts. */
const BARS = 4;

/** Looks random and is always the same, so an exercise can be continued. */
function scramble(seed: number): number {
  let x = Math.imul(seed + 1, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Chords that are learned together. */
const SHAPES = 3;
/** Times that each one is asked from memory. */
const STRUMS = 2;

/** Up and down, without repeating the turn. */
const roundTrip = <T>(up: readonly T[]): T[] => [...up, ...up.toReversed().slice(1)];

/**
 * Every step of an exercise, in order. After the last one it starts over. Empty
 * when nothing fits the options, and for random notes, which have no order.
 */
export const exerciseSteps = (...exercise: Parameters<typeof stepsOf>): Step[] =>
  stepsOf(...exercise).map((each, index) => ({ ...each, index }));

function stepsOf(
  spec: ExerciseSpec,
  instrument: Instrument,
  tuning: Tuning,
  options: NeckOptions,
): Step[] {
  const { maxFret, accidentals, skippedStrings = [], skippedNotes = [] } = options;
  const strings = tuning.strings.map((_, i) => i).filter((i) => !skippedStrings.includes(i));
  const wanted = (note: PitchClass) => !skippedNotes.includes(note);
  const place = (string: number, fret: number): Draft[] => {
    const midi = midiAt(instrument, tuning, { string, fret });
    if (midi === null || !wanted(pitchClassOf(midi))) return [];
    return [{ pitchClass: pitchClassOf(midi), string, midi, at: [{ string, fret }] }];
  };

  /** The hand learns here, not the ear: the notes the player skips are played too. */
  const press = (string: number, index: number, finger: number): Draft[] => {
    const at = { string, fret: index + finger - 1 };
    const midi = midiAt(instrument, tuning, at);
    return midi === null
      ? []
      : [{ pitchClass: pitchClassOf(midi), string, midi, finger, at: [at] }];
  };

  /** The shapes that this tuning allows. */
  const fit = (shapes: readonly ChordShape[]) =>
    shapes.flatMap((shape) => {
      const fitted = fitChord(instrument, tuning, shape);
      return fitted?.places.every(({ string }) => strings.includes(string)) ? [fitted] : [];
    });
  /** One string of a shape that is held whole. */
  const pluck = (shape: FittedChord, index: number): Draft[] => {
    const at = shape.places.at(index);
    const midi = at && midiAt(instrument, tuning, at);
    if (!at || midi === null || midi === undefined) return [];
    const around = shape.places.map((each, i) => ({ ...each, finger: shape.fingers[i] ?? null }));
    return [
      {
        pitchClass: pitchClassOf(midi),
        string: at.string,
        midi,
        root: shape.root,
        chord: shape.chord,
        finger: shape.fingers.at(index) ?? null,
        at: [at],
        around,
        rings: true,
      },
    ];
  };
  const strum = (shape: FittedChord): Draft => ({
    pitchClass: shape.root,
    root: shape.root,
    chord: shape.chord,
    shape,
    prompt: "strum",
    at: shape.places,
  });

  const roots = FOURTHS.filter((root) => wanted(root) && (accidentals || isNatural(root)));

  switch (spec.kind) {
    case "random":
      return [];
    case "note":
      return neckRoute(instrument, tuning, options).map((question) => {
        const on = (string: number) =>
          fretsFor(instrument, tuning, { ...question, string }, maxFret).map((fret) => ({
            string,
            fret,
          }));
        const others = strings.filter((string) => string !== question.string);
        return step({ ...question, at: on(question.string), around: others.flatMap(on) });
      });
    case "openStrings": {
      if (strings.length < 2) return [];
      // Neighbors, then every other one, and so on.
      const jumps = strings.slice(1).map((_, i) => i + 1);
      const orders = jumps.map((jump) =>
        strings.slice(0, -jump).flatMap((from, i) => [from, strings[i + jump] ?? from]),
      );
      return orders
        .map((order) => order.filter((string, i) => string !== order[i - 1]))
        .flatMap((order) => run(roundTrip(order).flatMap((string) => place(string, 0))));
    }
    case "unison":
      return strings.slice(1).flatMap((high, i) => {
        const low = strings[i] ?? high;
        const gap = (tuning.strings[high]?.midi ?? 0) - (tuning.strings[low]?.midi ?? 0);
        const pairs = Array.from({ length: Math.max(0, maxFret - gap + 1) }, (_, fret) => [
          ...place(low, fret + gap),
          ...place(high, fret),
        ]).flat();
        const natural = pairs.filter((pair) => accidentals || isNatural(pair.pitchClass));
        return [true, false].flatMap((guided) => natural.map((pair) => step({ ...pair, guided })));
      });
    case "frets":
      return spec.frets
        .filter((fret) => fret <= maxFret)
        .flatMap((fret) => {
          const lap = roundTrip(strings).flatMap((string) => place(string, fret));
          const around = lap.flatMap((each) => each.at ?? []);
          return run(lap.map((each) => ({ ...each, around })));
        });
    case "chromatic":
      return strings.flatMap((string) => {
        const frets = Array.from({ length: Math.min(maxFret, instrument.frets) + 1 }, (_, i) => i);
        return run(roundTrip(frets).flatMap((fret) => place(string, fret)));
      });
    case "cycle": {
      if (strings.length === 0) return [];
      const notes = Array.from({ length: 13 }, (_, i) => (i * spec.semitones) % 12);
      return run(
        notes.map((pitchClass, i) => {
          const all = strings.flatMap((string) =>
            fretsFor(instrument, tuning, { string, pitchClass }).map((fret) => ({ string, fret })),
          );
          const [nearest] = all.toSorted((a, b) => a.fret - b.fret);
          return { pitchClass, at: nearest ? [nearest] : [], prompt: i === 0 ? "note" : "next" };
        }),
      );
    }
    case "pulse":
      return roots.flatMap((pitchClass) => {
        const [string] = strings;
        if (string === undefined) return [];
        const [fret] = fretsFor(instrument, tuning, { string, pitchClass }, maxFret);
        const at = fret === undefined ? [] : place(string, fret);
        return run(at.flatMap((note) => Array.from({ length: spec.notes }, () => note)));
      });
    case "rhythm":
      return roots.flatMap((pitchClass) => {
        const [string] = strings;
        if (string === undefined) return [];
        const [fret] = fretsFor(instrument, tuning, { string, pitchClass }, maxFret);
        const [note] = fret === undefined ? [] : place(string, fret);
        if (!note) return [];
        return spec.figures.flatMap((figure) =>
          run([...figure].flatMap((mark, slot) => (mark === "x" ? [{ ...note, slot }] : []))),
        );
      });
    case "line": {
      const parts = Array.from({ length: Math.ceil(spec.bars.length / BARS) }, (_, i) =>
        spec.bars.slice(i * BARS, (i + 1) * BARS),
      );
      return roots.flatMap((key) =>
        parts.flatMap((bars) => {
          const drafts = bars.flatMap(({ root: distance, chord, notes }, bar): Draft[] => {
            const root = (key + distance) % 12;
            const sounding = notes.filter((each) => each !== null);
            const shape = shapeOf(instrument, tuning, strings, root, sounding) ?? [];
            const slots = notes.flatMap((each, i) => (each === null ? [] : [i]));
            return shape.map(({ semitones, position }, i) => ({
              pitchClass: (root + semitones) % 12,
              semitones,
              root,
              chord,
              slot: bar * notes.length + (slots[i] ?? 0),
              at: [position],
            }));
          });
          const written = bars.flatMap(({ notes }) => notes.filter((each) => each !== null));
          return drafts.length === written.length ? run(drafts) : [];
        }),
      );
    }
    case "fingers": {
      const index = Math.min(spec.fret, maxFret - FINGERS + 1);
      if (index < 1) return [];
      return spec.orders.flatMap((order) =>
        run(strings.flatMap((string) => order.flatMap((finger) => press(string, index, finger)))),
      );
    }
    case "shifts": {
      const frets = spec.frets.filter((fret) => fret + FINGERS - 1 <= maxFret);
      if (frets.length < 2) return [];
      const order = Array.from({ length: FINGERS }, (_, i) => i + 1);
      return strings.flatMap((string) =>
        run(frets.flatMap((index) => order.flatMap((finger) => press(string, index, finger)))),
      );
    }
    case "legato": {
      const bends = spec.notes.some(({ how }) => how === "bend");
      return (bends ? strings.slice(-BENDING_STRINGS) : strings).flatMap((string) => {
        const once = spec.notes.flatMap(({ fret, finger, how = null }) =>
          press(string, fret - finger + 1, finger).map((each) => ({ ...each, how })),
        );
        if (once.length < spec.notes.length) return [];
        return run(Array.from({ length: LEGATO_TIMES }, () => once).flat());
      });
    }
    case "chords": {
      const all = fit(spec.shapes);
      return Array.from({ length: Math.ceil(all.length / SHAPES) }, (_, i) =>
        all.slice(i * SHAPES, (i + 1) * SHAPES),
      ).flatMap((group) => [
        ...group.flatMap((shape) =>
          shape.places
            .flatMap((_, i) => pluck(shape, i))
            .map((draft, i, all) =>
              step({ ...draft, guided: true, first: i === 0, last: i === all.length - 1 }),
            ),
        ),
        ...Array.from({ length: STRUMS }, () => group).flatMap((lap) =>
          lap.map((shape) => step(strum(shape))),
        ),
      ]);
    }
    case "changes": {
      const { length } = spec.figure;
      const slots = [...spec.figure].flatMap((mark, slot) => (mark === "x" ? [slot] : []));
      return spec.progressions.flatMap((progression) => {
        const shapes = fit(progression);
        if (shapes.length < progression.length) return [];
        return run(
          shapes.flatMap((shape, bar) =>
            slots.map((slot) => ({ ...strum(shape), slot: bar * length + slot })),
          ),
        );
      });
    }
    case "arpeggios":
      return spec.progressions.flatMap((progression) => {
        const shapes = fit(progression);
        if (shapes.length < progression.length) return [];
        return run(shapes.flatMap((shape) => spec.order.flatMap((index) => pluck(shape, index))));
      });
    case "ear": {
      const order: Pattern[] = [];
      return Array.from({ length: EAR_LAPS * roots.length }, (_, i) => i).flatMap((i) => {
        const root = roots[i % roots.length] ?? 0;
        let chosen = scramble(i) % spec.patterns.length;
        const latest = order.slice(-EAR_REPEATS);
        if (latest.length === EAR_REPEATS && latest.every((each) => each === spec.patterns[chosen]))
          chosen = (chosen + 1) % spec.patterns.length;
        const pattern = spec.patterns[chosen];
        if (pattern) order.push(pattern);
        const shape =
          pattern && shapeOf(instrument, tuning, strings, root, [0, ...pattern.semitones]);
        if (!shape) return [];
        return shape.map(({ semitones, position }, note) =>
          step({
            pitchClass: (root + semitones) % 12,
            semitones,
            // Naming the interval would give the answer away.
            pattern: note === 0 ? null : pattern.id,
            root,
            guided: note === 0,
            prompt: note === 0 ? "note" : "ear",
            at: [position],
            first: note === 0,
            last: note === shape.length - 1,
          }),
        );
      });
    }
    case "theory": {
      const nearest = (pitchClass: PitchClass) =>
        strings
          .flatMap((string) =>
            fretsFor(instrument, tuning, { string, pitchClass }).map((fret) => ({ string, fret })),
          )
          .toSorted((a, b) => a.fret - b.fret)
          .slice(0, 1);
      const all = spec.patterns.flatMap((pattern, shift) =>
        roots.flatMap((_, i) => {
          // Each one starts at another root, so the answers do not follow a pattern.
          const root = roots[(i + shift * 2) % roots.length] ?? 0;
          const [semitones = 0] = pattern.semitones;
          const pitchClass = (root + semitones) % 12;
          if (nearest(pitchClass).length === 0) return [];
          const place = { at: nearest(pitchClass), around: nearest(root) };
          return [{ pitchClass, semitones, pattern: pattern.id, root, prompt: "theory", ...place }];
        }),
      ) satisfies Draft[];
      const mixed = all.toSorted(
        (a, b) => (all.indexOf(a) % roots.length) - (all.indexOf(b) % roots.length),
      );
      return Array.from({ length: Math.ceil(mixed.length / THEORY_AT_ONCE) }, (_, i) =>
        mixed.slice(i * THEORY_AT_ONCE, (i + 1) * THEORY_AT_ONCE),
      ).flatMap((group) =>
        [true, false].flatMap((guided) => group.map((draft) => step({ ...draft, guided }))),
      );
    }
    case "pattern":
      return roots.flatMap((root, turn) =>
        spec.patterns.flatMap((pattern) => {
          const { reach, sequence } = spec;
          const shape = reach
            ? placeScale(instrument, tuning, strings, root, pattern.semitones, reach, turn)
            : shapeOf(instrument, tuning, strings, root, [0, ...pattern.semitones]);
          if (!shape) return [];
          const line = sequence ? inSequence(shape, sequence) : shape;
          const up = spec.fromRoot
            ? shape.slice(1).flatMap((each) => [...shape.slice(0, 1), each])
            : line;
          const around = shape.map((each) => each.position);
          const order = spec.back && !spec.fromRoot ? roundTrip(up) : up;
          return run(
            order.map(({ semitones, position }, i) => ({
              pitchClass: pitchClassOf(root + semitones),
              semitones,
              pattern: pattern.id,
              root,
              prompt: i === 0 ? "note" : "degree",
              at: [position],
              around,
            })),
          );
        }),
      );
  }
}

/**
 * Places a pattern without moving the hand, as low as it fits. The player may
 * use any other place: this one is only the example.
 */
function shapeOf(
  instrument: Instrument,
  tuning: Tuning,
  strings: readonly number[],
  root: PitchClass,
  semitones: readonly number[],
): { semitones: number; position: Position }[] | null {
  for (const string of strings) {
    for (const fret of fretsFor(instrument, tuning, { string, pitchClass: root }, 12)) {
      const low = midiAt(instrument, tuning, { string, fret }) ?? 0;
      const shape = semitones.flatMap((distance) => {
        if (distance === 0) return [{ semitones: 0, position: { string, fret } }];
        const reach = (at: Position) => Math.abs(at.fret - fret - 1);
        const [position] = positionsOf(instrument, tuning, low + distance)
          .filter((at) => strings.includes(at.string) && at.string >= string)
          .toSorted((a, b) => reach(a) - reach(b));
        return position ? [{ semitones: distance, position }] : [];
      });
      if (shape.length === semitones.length) return shape;
    }
  }
  return null;
}

/**
 * `root` is the pitch that the player chose as root, once known. It may have been heard an
 * octave away, so the place that is being shown is always right.
 */
export function judgeStep(
  instrument: Instrument,
  tuning: Tuning,
  { pitchClass, string, midi, semitones, guided, at }: Step,
  played: number,
  root: number | null,
): Answer {
  if (pitchClassOf(played) !== pitchClass) return "wrong_note";
  const exact = semitones !== null && root !== null ? root + semitones : midi;
  if (exact !== null) {
    const isShown = guided && at.some((place) => midiAt(instrument, tuning, place) === played);
    return played === exact || isShown ? "right" : "wrong_octave";
  }
  if (string !== null) return judge(instrument, tuning, { string, pitchClass }, played);
  return "right";
}

/** From a string to its harmonics that are another note, in semitones. */
const HARMONICS: readonly number[] = [19, 28, 31];

/**
 * Whether a wrong note may be a harmonic of the one that was asked. A poor microphone loses
 * the lowest part of a string and what is left looks like another note, but nobody goes that
 * far by mistake.
 */
export const mayBeHarmonic = (
  instrument: Instrument,
  tuning: Tuning,
  { at }: Step,
  played: number,
): boolean =>
  at.some((place) => HARMONICS.includes(played - (midiAt(instrument, tuning, place) ?? played)));

/** Whether there is anything to play with these options. */
export function hasSteps(
  spec: ExerciseSpec,
  instrument: Instrument,
  tuning: Tuning,
  options: NeckOptions,
): boolean {
  const all = spec.kind === "random" ? neckQuestions : exerciseSteps.bind(null, spec);
  return all(instrument, tuning, options).length > 0;
}
