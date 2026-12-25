import { onCleanup } from "solid-js";

const CONTROLS = "input, textarea, select, button, a, summary, dialog, .view";

/**
 * The space bar, or a tap anywhere, pauses and goes on. The buttons do their own. Whoever
 * leaves the app finds it paused.
 */
export function onToggle(toggle: () => void, isPaused?: () => boolean) {
  const leave = () => {
    if (document.hidden && isPaused && !isPaused()) toggle();
  };
  document.addEventListener("visibilitychange", leave);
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
    document.removeEventListener("visibilitychange", leave);
    document.removeEventListener("keydown", listen);
    document.removeEventListener("click", tap);
  });
}
