export interface LoudNote {
  readonly midi: number;
  /** The most that it reaches. */
  readonly level: number;
}

/** Strings and frets sound different: only the same note is compared, this many times at least. */
const ENOUGH = 4;
/** Half, or twice, of the usual one is heard at once. */
const UNEVEN = 2;

/** Notes that sounded much softer or louder than the others like them. Null: nothing to compare. */
export function judgeVolume(
  notes: readonly LoudNote[],
): { readonly soft: number; readonly loud: number } | null {
  let [soft, loud, compared] = [0, 0, 0];
  for (const midi of new Set(notes.map((note) => note.midi))) {
    const levels = notes.filter((note) => note.midi === midi).map(({ level }) => level);
    if (levels.length < ENOUGH) continue;
    compared++;
    const usual = levels.toSorted((a, b) => a - b)[levels.length >> 1] ?? 0;
    soft += levels.filter((level) => level * UNEVEN < usual).length;
    loud += levels.filter((level) => level > usual * UNEVEN).length;
  }
  return compared > 0 ? { soft, loud } : null;
}
