import { onCleanup } from "solid-js";

/** The space bar pauses and goes on, unless it is writing or pressing something. */
export function onSpace(toggle: () => void) {
  const listen = (event: KeyboardEvent) => {
    const at = event.target as HTMLElement | null;
    if (event.code !== "Space" || event.repeat) return;
    if (at?.closest("input, textarea, select, button, a, summary, dialog")) return;
    event.preventDefault();
    toggle();
  };
  document.addEventListener("keydown", listen);
  onCleanup(() => document.removeEventListener("keydown", listen));
}
