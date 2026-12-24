import { onCleanup } from "solid-js";

const CONTROLS = "input, textarea, select, button, a, summary, dialog, .view";

/** The space bar, or a tap anywhere, pauses and goes on. The buttons do their own. */
export function onToggle(toggle: () => void) {
  const listen = (event: KeyboardEvent) => {
    const at = event.target as HTMLElement | null;
    if (event.code !== "Space" || event.repeat) return;
    if (at?.closest(CONTROLS)) return;
    event.preventDefault();
    toggle();
  };
  const tap = (event: MouseEvent) => {
    const at = event.target as HTMLElement | null;
    if (at?.closest(".prompt") && !at.closest(CONTROLS)) toggle();
  };
  document.addEventListener("keydown", listen);
  document.addEventListener("click", tap);
  onCleanup(() => {
    document.removeEventListener("keydown", listen);
    document.removeEventListener("click", tap);
  });
}
