import { CHORDS, type ChordKind, type ChordShape } from "@bassup/core";
import * as v from "valibot";
import chords from "./chords.json" with { type: "json" };

/** One character for each of the six strings, the lowest first. "x" does not sound. */
const strings = (characters: RegExp) =>
  v.pipe(
    v.string(),
    v.length(6),
    v.regex(characters),
    v.transform((text) => [...text].map((each) => (each === "x" ? null : Number(each)))),
  );

export const chordsSchema = v.pipe(
  v.array(
    v.pipe(
      v.strictObject({
        id: v.pipe(v.string(), v.regex(/^[a-z]+(-[a-z]+)*$/)),
        chord: v.picklist(Object.keys(CHORDS) as ChordKind[]),
        frets: strings(/^[x\d]+$/),
        /** "0" for an open string. The same finger on many strings is a barre. */
        fingers: strings(/^[x0-4]+$/),
      }),
      v.check(
        ({ frets, fingers }) =>
          frets.every((fret, i) => {
            const finger = fingers[i];
            return fret === null ? finger === null : (fret === 0) === (finger === 0);
          }),
        "A finger for each string that is pressed, and only for those",
      ),
    ),
  ),
  v.check((list) => new Set(list.map(({ id }) => id)).size === list.length, "Duplicate chord id"),
);

export const chordLibrary: readonly ChordShape[] = v
  .parse(chordsSchema, chords)
  .map((shape) => ({ ...shape, fingers: shape.fingers.map((finger) => finger || null) }));
