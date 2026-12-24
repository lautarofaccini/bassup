import { createSignal, onCleanup } from "solid-js";

/** The second time, in this time, it leaves what is being played. */
const AGAIN_MS = 3000;

/** The back button was pressed once, and it needs another one. */
const [leaving, setLeaving] = createSignal(false);

export { leaving };

const depthNow = () => Number(history.state?.depth ?? 0);

/**
 * The back button of the phone, or of the browser, goes to the screen before instead
 * of closing the app. While something is played it takes two, so it is not lost.
 */
export function createBack(onBack: () => boolean) {
  let depth = depthNow();
  let timer = 0;
  function grow(needed: number) {
    while (depth < needed) history.pushState({ depth: ++depth }, "");
  }
  function calm() {
    clearTimeout(timer);
    setLeaving(false);
  }
  let needed = 0;
  const listen = () => {
    const isBack = depthNow() < depth;
    depth = depthNow();
    if (!isBack) return;
    if (needed === 0) {
      // The first screen has nothing before: the app closes, as usual.
      history.go(-depth - 1);
      return;
    }
    if (needed === 2 && !leaving()) {
      setLeaving(true);
      timer = window.setTimeout(() => {
        setLeaving(false);
        grow(needed);
      }, AGAIN_MS);
      return;
    }
    calm();
    if (onBack()) grow(needed);
  };
  window.addEventListener("popstate", listen);
  onCleanup(() => {
    window.removeEventListener("popstate", listen);
    clearTimeout(timer);
  });
  /** How many times back has to be pressed in this screen. */
  return (times: 0 | 1 | 2) => {
    calm();
    needed = times;
    grow(times);
  };
}
