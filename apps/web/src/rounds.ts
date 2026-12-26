import type { Exercise, Module } from "@bassup/content";
import { type TrialPart, trialLibrary } from "@bassup/content/trials";
import { exerciseSteps, seriesOf } from "@bassup/core";
import type { JamPlan } from "./jam.ts";
import { moduleName } from "./names.ts";
import type { Pace, Pass } from "./passes.ts";
import { disciplines, exerciseOf, isPlayable } from "./plan.ts";
import { instrument, neckOptions, settings, t, tuning } from "./settings.ts";
import { FULL_SPEED, type KeptSong } from "./songs.ts";

/** Something to play in the test mode. */
export type TestItem = {
  readonly id: string;
  readonly section: string;
  readonly name: string;
} & (
  | { readonly kind: "exercise"; readonly exercise: Exercise }
  | { readonly kind: "part"; readonly part: TrialPart }
  | { readonly kind: "jam" }
  | { readonly kind: "song"; readonly song: KeptSong }
);

/** Besides the disciplines. */
export const MORE = "more";
export const FREE = "free";
export const QUESTIONS = "questions";

/** What is played without metronome. */
const MENTAL: readonly Module[] = ["ear", "theory"];
/** Against the tempo of the exercise. With many notes in each beat, less. */
const FAST = { few: 2, many: 1.5 };
const MANY = 3;
/** Of an improvisation. */
const JAM_BPM = { slow: 80, fast: 140 };
/** Of the written tempo of a tablature. */
const SONG_SPEED = { slow: 70, fast: FULL_SPEED };
export const JAM_TEST_SECONDS = 25;

export const sectionName = (id: string): string => {
  if (id === MORE) return t().moreTechniques;
  if (id === FREE) return t().improviseAndTabs;
  if (id === QUESTIONS) return t().testQuestions;
  return moduleName(id as Module);
};

/** Everything that can be tested with the instrument in use. */
export function testItems(songs: readonly KeptSong[]): TestItem[] {
  const { language, instrument } = settings;
  const exercises = disciplines().flatMap(({ id: section, steps }) =>
    [...new Set(steps.map(({ exercise }) => exercise))].flatMap((id): TestItem[] => {
      const exercise = exerciseOf(id);
      if (!exercise || !isPlayable(exercise)) return [];
      return [{ kind: "exercise", id, section, name: exercise.name[language], exercise }];
    }),
  );
  const parts = trialLibrary.parts
    .filter((part) => (part.instrument ?? instrument) === instrument)
    .map(
      (part): TestItem => ({
        kind: "part",
        id: `part-${part.id}`,
        section: MORE,
        name: part.name[language],
        part,
      }),
    );
  const jam: TestItem = { kind: "jam", id: "jam", section: FREE, name: t().improvise };
  const tabs = songs
    .filter((song) => (song.instrument ?? "bass") === instrument)
    .map(
      (song): TestItem => ({
        kind: "song",
        id: `song-${song.id}`,
        section: FREE,
        name: song.name,
        song,
      }),
    );
  // An exercise may be in two disciplines.
  return [
    ...new Map([...exercises, ...parts, jam, ...tabs].map((each) => [each.id, each])).values(),
  ];
}

export function pacesOf(item: TestItem): Pace[] {
  if (item.kind === "part") return ["once"];
  if (item.kind === "exercise" && MENTAL.includes(item.exercise.module)) return ["once"];
  return mistakeOf(item) ? ["slow", "fast", "wrong"] : ["slow", "fast"];
}

/** How to play it wrong. */
export const mistakeOf = (item: TestItem): string | undefined =>
  item.kind === "exercise" ? trialLibrary.mistakes[item.id]?.[settings.language] : undefined;

/** Null when it has no metronome. For a tablature, the part of its tempo. */
export function tempoOf(item: TestItem, pace: Pace): number | null {
  const isFast = pace === "fast";
  if (item.kind === "jam") return isFast ? JAM_BPM.fast : JAM_BPM.slow;
  if (item.kind === "song") return isFast ? SONG_SPEED.fast : SONG_SPEED.slow;
  if (item.kind === "part" || !item.exercise.tempo) return null;
  const { bpm, notesPerBeat } = item.exercise.tempo;
  return isFast ? bpm * (notesPerBeat >= MANY ? FAST.many : FAST.few) : bpm;
}

export const paceName = (item: Pick<TestItem, "kind">, pace: Pace, tempo: number | null) => {
  const name = pace === "once" ? "" : t().paces[pace];
  if (tempo === null) return name;
  return `${name} · ${item.kind === "song" ? `${tempo} %` : t().bpm(tempo)}`;
};

export const jamToTest = (bpm: number): JamPlan => ({
  bpm,
  click: true,
  tonic: 0,
  progression: null,
  guide: [],
});

/** What comes before each pass, and its result. */
const AROUND = 12;
const QUESTIONS_TIME = 35;
const PART_AROUND = 15;
const SONG_TIME = 15;

/** Some seconds, to know how long it takes. */
function secondsOf(item: TestItem): number {
  return pacesOf(item).reduce((sum, pace) => {
    const tempo = tempoOf(item, pace);
    if (item.kind === "part") return sum + PART_AROUND + item.part.seconds;
    if (item.kind === "jam") return sum + AROUND + JAM_TEST_SECONDS;
    if (item.kind === "song") return sum + AROUND + SONG_TIME;
    if (tempo === null) return sum + AROUND + QUESTIONS_TIME;
    const { exercise } = item;
    const [series = []] = seriesOf(
      exerciseSteps(exercise, instrument(), tuning(), neckOptions(exercise)),
    );
    const slots = (series.at(-1)?.slot ?? series.length) + 1;
    const beats = 4 + slots / (exercise.tempo?.notesPerBeat ?? 1);
    return sum + AROUND + (60 / tempo) * beats;
  }, 0);
}
export const minutesOf = (items: readonly TestItem[]) =>
  Math.ceil(items.reduce((sum, item) => sum + secondsOf(item), 0) / 60);

/** Those that were not played at every tempo yet. */
export const pendingOf = (items: readonly TestItem[], done: readonly Pass[]) =>
  items.filter((item) => !isTested(item, done));
export const isTested = (item: TestItem, done: readonly Pass[]) =>
  pacesOf(item).every((pace) => done.some((each) => each.item === item.id && each.pace === pace));

/** In a list. With every note right, the reason why it was not clean. */
export function shortResult(pass: Pass): string {
  const { kind, pace, right, all, clean } = pass;
  if (pace === "wrong") return clean ? t().mistakeMissed : t().mistakeNoticed;
  const isPlain = kind !== "part" && kind !== "jam" && (clean || right < all);
  return isPlain ? `${right}/${all}` : resultText(pass);
}

/** "Slow: 6 of 8", or what it recognized. */
export function resultText(pass: Pass): string {
  const { kind, pace, right, all, extra, clean, detail } = pass;
  if (kind === "jam") return t().heardNotes(all);
  if (kind === "part") {
    const names =
      (detail.techniques as readonly [keyof ReturnType<typeof t>["techniques"]][]) ?? [];
    const counts = [...Map.groupBy(names, ([name]) => name)].map(
      ([name, { length }]) => `${t().techniques[name]} ×${length}`,
    );
    return [t().heardNotes(all), ...counts].join(" · ");
  }
  const parts = [`${right}/${all}`];
  if (extra > 0) parts.push(t().extraNotes(extra));
  const uneven = Number(detail.soft ?? 0) + Number(detail.loud ?? 0);
  if (uneven > 0) parts.push(t().unevenNotes(uneven));
  const off = Number(detail.off ?? 0);
  if (off > 0) parts.push(t().offBeat(off));
  if (pace === "wrong") parts.push(clean ? t().mistakeMissed : t().mistakeNoticed);
  return parts.join(" · ");
}
