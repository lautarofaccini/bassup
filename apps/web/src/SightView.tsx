import { Show } from "solid-js";
import { t } from "./settings.ts";
import type { Sight } from "./sight.ts";

export const sightText = (sight: Sight): string => {
  const state = sight.state();
  if (state === "failed") return t().cameraErrors[sight.error()] ?? t().cameraFailed;
  return { opening: t().openingCamera, looking: t().lookingNeck, ready: t().seesNeck }[state];
};

/** The picture, with the neck that it found. */
export function SightPicture(props: { sight: Sight }) {
  const { sight } = props;
  const outline = () => {
    const marks = sight.marks();
    if (!marks) return "";
    return [marks.nutLow, marks.twelveLow, marks.twelveHigh, marks.nutHigh]
      .map(({ x, y }) => `${100 * x},${100 * y}`)
      .join(" ");
  };
  return (
    <div class="picture">
      {sight.video}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={outline()} />
      </svg>
    </div>
  );
}

/** What the camera sees, to place it or the instrument. */
export function SightView(props: { sight: Sight }) {
  return (
    <div class="sight">
      <Show when={props.sight.state() !== "failed"}>
        <SightPicture sight={props.sight} />
      </Show>
      <p role="status">{sightText(props.sight)}</p>
    </div>
  );
}
