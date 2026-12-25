import { createSignal } from "solid-js";

const query = window.matchMedia("(max-aspect-ratio: 1)");
const [isTall, setIsTall] = createSignal(query.matches);
query.addEventListener("change", () => setIsTall(query.matches));

/** A phone held upright: the neck gets fewer frets, and bigger. */
export { isTall };
