import type { ExampleNote } from "@bassup/content/trials";
import { createSignal, onCleanup, onMount } from "solid-js";
import { createCues, type Sounding } from "./cues.ts";
import { Neck, type Place } from "./Neck.tsx";
import type { Touch } from "./pluck.ts";
import { t, tuning } from "./settings.ts";
import { Timeline } from "./Timeline.tsx";

/** Until the first note, to look at the neck. */
const LEAD = 1;
/** After the last note, to see that it ended. */
const AFTER = 0.8;
/** Every string of the neck is this far from the next: a bend moves less. */
const LIFT = 0.45;

const stringOf = ({ string }: ExampleNote) =>
  string < 0 ? tuning().strings.length + string : string;
const midiOf = (note: ExampleNote, fret = note.fret) =>
  (tuning().strings[stringOf(note)]?.midi ?? 0) + fret;

/** Lowest and highest pitch of an example, or null when it says nothing. */
export function rangeOf(notes: readonly ExampleNote[]): [number, number] | null {
  if (notes.some(({ how }) => how === "mute")) return null;
  if (new Set(notes.map(({ at }) => at)).size < notes.length) return null;
  const all = notes.flatMap((note) => [
    midiOf(note),
    midiOf(note, note.to ?? note.fret) + (note.how === "bend" ? 1 : 0),
  ]);
  return [Math.min(...all), Math.max(...all)];
}

const TOUCH: Record<ExampleNote["how"], Touch> = {
  pluck: "pluck",
  hammer: "legato",
  pull: "legato",
  slide: "pluck",
  bend: "pluck",
  tap: "legato",
  mute: "muted",
  slap: "slap",
};

/** Of each string of a chord: together they are as loud as one. */
const TOGETHER = 0.3;

const sounding = (note: ExampleNote, _: number, all: readonly ExampleNote[]): Sounding => ({
  ...(all.filter(({ at }) => at === note.at).length > 1 && { volume: TOGETHER }),
  at: note.at,
  length: note.length,
  midi: midiOf(note),
  to: note.to === undefined ? undefined : midiOf(note, note.to),
  bends: note.how === "bend",
  touch: TOUCH[note.how],
});

/** From 0 to 1 between two moments. */
const ramp = (at: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));

/** Where the finger is at that moment of the note, from 0 to 1. The same as it sounds. */
function placeOf(note: ExampleNote, at: number): Place {
  const string = stringOf(note);
  const slid = note.to === undefined ? 0 : (note.to - note.fret) * ramp(at, 0.35, 0.5);
  const bent = note.how === "bend" ? ramp(at, 0.2, 0.45) - ramp(at, 0.6, 0.85) : 0;
  return { string, fret: note.fret + slid, lift: LIFT * bent };
}

/** The places of an example, without moving. */
export function ExamplePlaces(props: { notes: readonly ExampleNote[] }) {
  const places = () => {
    const all = props.notes.flatMap((note) => [
      { string: stringOf(note), fret: note.fret },
      ...(note.to === undefined ? [] : [{ string: stringOf(note), fret: note.to }]),
    ]);
    return [...new Map(all.map((each) => [`${each.string}/${each.fret}`, each])).values()];
  };
  return <Neck at={places()} />;
}

/** Plays how something has to sound, and shows it on the neck. */
export function Example(props: { notes: readonly ExampleNote[]; onDone: () => void }) {
  const cues = createCues();
  const end = Math.max(...props.notes.map(({ at, length }) => at + length));
  const [now, setNow] = createSignal(-LEAD);
  let frame = 0;
  onMount(() => {
    const start = cues.now() + LEAD;
    cues.strum(props.notes.map(sounding), tuning().a4Hz, LEAD);
    const follow = () => {
      setNow(cues.now() - start);
      if (now() < end + AFTER) frame = requestAnimationFrame(follow);
      else props.onDone();
    };
    follow();
  });
  onCleanup(() => {
    cancelAnimationFrame(frame);
    cues.close();
  });
  const active = () => props.notes.filter(({ at, length }) => now() >= at && now() < at + length);
  const next = () => props.notes.find(({ at }) => at > now()) ?? props.notes.at(-1);
  return (
    <>
      <p class="move">
        {active()[0]
          ? t().moves[active()[0]?.how ?? "pluck"]
          : now() > 0 && now() < end
            ? t().rest
            : "\u00a0"}
      </p>
      <Neck
        at={active().map((note) => placeOf(note, (now() - note.at) / note.length))}
        around={active().length === 0 && next() ? [placeOf(next() as ExampleNote, 0)] : []}
      />
      <Timeline
        notes={props.notes.map((note) => ({
          at: note.at,
          length: note.length,
          string: stringOf(note),
          label:
            note.how === "mute"
              ? "x"
              : note.to === undefined
                ? String(note.fret)
                : `${note.fret}→${note.to}`,
        }))}
        total={end}
        now={Math.min(end, Math.max(0, now()))}
      />
    </>
  );
}
