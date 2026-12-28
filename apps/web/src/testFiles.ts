import { type FileToSave, timestamp } from "./files.ts";
import { filmExtension } from "./film.ts";
import type { Pass } from "./passes.ts";
import { BUILD, platform } from "./platform.ts";
import type { TestItem } from "./rounds.ts";
import { settings } from "./settings.ts";
import { zip } from "./zip.ts";

const KEY = "bassup.savedTests";
/** A pass that is played again is another one. */
const keyOf = ({ id, at }: Pass) => `${id}@${at}`;

function readSaved(): readonly string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(saved) ? saved.map(String) : [];
  } catch {
    return [];
  }
}

/** Those that were never taken out of the app. */
export function notSaved(done: readonly Pass[]): Pass[] {
  const saved = new Set(readSaved());
  return done.filter((pass) => !saved.has(keyOf(pass)));
}

/** `all` are the ones that are kept: the rest is forgotten. */
export function markSaved(taken: readonly Pass[], all: readonly Pass[]) {
  const known = new Set([...readSaved(), ...taken.map(keyOf)]);
  try {
    localStorage.setItem(KEY, JSON.stringify(all.map(keyOf).filter((key) => known.has(key))));
  } catch {}
}

export const megabytes = (done: readonly Pass[]) =>
  Math.ceil(
    done.reduce((sum, { sound, film }) => sum + (sound?.size ?? 0) + (film?.size ?? 0), 0) / 1e6,
  );

/** What the player told, and where. */
export type Told = object;

const reportOf = (told: Told) => ({
  test: "round",
  platform: platform(),
  build: BUILD,
  instrument: settings.instrument,
  tuning: settings.tuningId,
  userAgent: navigator.userAgent,
  ...told,
});

const byDate = (done: readonly Pass[]) => done.toSorted((a, b) => a.at - b.at);

const SUMMARY = ["spreadMs", "driftMs", "offsetMs", "plain", "soft", "loud", "camera", "withHand"];

/** One line for each pass: short enough to paste in a chat. */
export function testText(done: readonly Pass[], told: Told): string {
  const lines = byDate(done).map(
    ({ item, kind, pace, bpm, take, right, all, extra, clean, disputed, detail }) =>
      JSON.stringify({
        item: kind === "song" ? "song" : item,
        pace,
        ...(bpm !== null && { bpm }),
        ...(take > 1 && { take }),
        result: `${right}/${all}`,
        ...(extra > 0 && { extra }),
        clean,
        ...(disputed && { appWasWrong: true }),
        ...Object.fromEntries(
          SUMMARY.filter((key) => detail[key]).map((key) => [key, detail[key]]),
        ),
      }),
  );
  return `${JSON.stringify(reportOf(told))}\n${lines.join("\n")}`;
}

/** The recordings of some passes, and all that was measured in them. */
function recordingsOf(done: readonly Pass[], told: Told, name = "") {
  const files: FileToSave[] = [];
  const passes = byDate(done).map(({ sound, film, profileId: _, id: __, ...pass }) => {
    const title = `${name}${[pass.item, pass.pace, pass.take].join("-")}`;
    if (sound) files.push({ name: `${title}.wav`, blob: sound });
    if (film) files.push({ name: `${title}.${filmExtension(film)}`, blob: film });
    return { file: title, ...pass };
  });
  return { files, json: JSON.stringify({ ...reportOf(told), passes }) };
}

const nameNow = () => `bassup-testeo-${platform()}-${timestamp()}`;

/** A few passes, file by file: a phone shares these, and it does not share a ZIP. */
export function looseFiles(done: readonly Pass[], told: Told): FileToSave[] {
  const name = nameNow();
  const { files, json } = recordingsOf(done, told, `${name}-`);
  return [...files, { name: `${name}.txt`, blob: new Blob([json], { type: "text/plain" }) }];
}

/** Many passes: a ZIP for each section. */
export async function* zippedFiles(
  items: readonly TestItem[],
  done: readonly Pass[],
  told: Told,
): AsyncGenerator<FileToSave> {
  const name = nameNow();
  yield { name: `${name}.txt`, blob: new Blob([testText(done, told)], { type: "text/plain" }) };
  for (const section of new Set(items.map((item) => item.section))) {
    const inside = new Set(items.flatMap((item) => (item.section === section ? item.id : [])));
    const found = done.filter(({ item }) => inside.has(item));
    if (found.length === 0) continue;
    const { files, json } = recordingsOf(found, told);
    const results = { name: "results.json", blob: new Blob([json], { type: "application/json" }) };
    yield { name: `${name}-${section}.zip`, blob: await zip([...files, results]) };
  }
}
