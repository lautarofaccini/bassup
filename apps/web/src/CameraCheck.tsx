import { onCleanup, Show } from "solid-js";
import { sight, useCamera } from "./camera.ts";
import { Inner } from "./Shell.tsx";
import { SightView } from "./SightView.tsx";
import { t } from "./settings.ts";

/** What the camera needs to keep here: nothing is played. */
const SECONDS = 1;

/** Shows what the camera sees, to place it once. */
export function CameraCheck(props: { onBack: () => void }) {
  onCleanup(useCamera(() => performance.now() / 1000, SECONDS));
  return (
    <Inner class="camera-check" title={t().camera} onBack={props.onBack}>
      <Show when={sight()} keyed fallback={<p>{t().openingCamera}</p>}>
        {(now) => <SightView sight={now} />}
      </Show>
      <p>{t().withCameraHint}</p>
    </Inner>
  );
}
