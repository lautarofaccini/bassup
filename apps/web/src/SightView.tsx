import { Show } from "solid-js";
import { t } from "./settings.ts";
import type { Sight } from "./sight.ts";

/** What the camera sees, small, to place the bass. */
export function SightView(props: { sight: Sight }) {
  const { sight } = props;
  const outline = () => {
    const marks = sight.marks();
    if (!marks) return "";
    return [marks.nutLow, marks.twelveLow, marks.twelveHigh, marks.nutHigh]
      .map(({ x, y }) => `${100 * x},${100 * y}`)
      .join(" ");
  };
  const text = () => {
    if (sight.state() === "failed") return t().cameraErrors[sight.error()] ?? t().cameraFailed;
    return { opening: t().openingCamera, looking: t().lookingNeck, ready: t().seesNeck }[
      sight.state() as "opening" | "looking" | "ready"
    ];
  };
  return (
    <aside class="sight" classList={{ ready: sight.state() === "ready" }}>
      <Show when={sight.state() !== "failed"}>
        <div class="picture">
          {sight.video}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={outline()} />
          </svg>
        </div>
      </Show>
      <small>{text()}</small>
    </aside>
  );
}
