import { createSignal } from "solid-js";

function matches(text: string) {
  const query = window.matchMedia(text);
  const [is, setIs] = createSignal(query.matches);
  query.addEventListener("change", () => setIs(query.matches));
  return is;
}

/** A phone held upright: the neck gets fewer frets, and bigger. */
export const isTall = matches("(max-aspect-ratio: 1)");
/** A phone on its side: there is height for a single line of notes. */
export const isFlat = matches("(min-aspect-ratio: 1) and (max-height: 30rem)");
