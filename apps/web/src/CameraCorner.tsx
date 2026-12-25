import { createEffect, createSignal, Show } from "solid-js";
import { turnCameraOff } from "./camera.ts";
import { IconButton } from "./icons.tsx";
import { SightPicture, SightView, sightText } from "./SightView.tsx";
import { t } from "./settings.ts";
import type { Sight } from "./sight.ts";

/**
 * The camera while playing. Its picture is only there while it does not find the neck, and
 * can be hidden: then it is a button like the others.
 */
export function CameraCorner(props: { sight: Sight }) {
  let dialog: HTMLDialogElement | undefined;
  const [isOpen, setIsOpen] = createSignal(false);
  const [isHidden, setIsHidden] = createSignal(false);
  const { sight } = props;
  const isSearching = () => sight.state() === "opening" || sight.state() === "looking";
  const isSmall = () => isSearching() && !isHidden() && !isOpen();
  createEffect(() => {
    if (isOpen()) dialog?.showModal();
  });
  const label = () => `${t().camera}: ${sightText(sight)}`;
  return (
    <aside class="camera-corner" classList={{ small: isSmall() }}>
      <Show
        when={isSmall()}
        fallback={
          <IconButton
            icon="camera"
            class={`state ${sight.state() === "ready" ? "" : "off"}`}
            label={label()}
            onClick={() => setIsOpen(true)}
          />
        }
      >
        <IconButton icon="close" label={t().hideCamera} onClick={() => setIsHidden(true)} />
        <button
          type="button"
          class="view-button"
          aria-label={label()}
          title={label()}
          onClick={() => setIsOpen(true)}
        >
          <SightPicture sight={sight} />
        </button>
      </Show>
      <dialog
        ref={dialog}
        class="camera-dialog"
        aria-label={t().camera}
        onClose={() => setIsOpen(false)}
      >
        <Show when={isOpen()}>
          <SightView sight={sight} />
          <div class="actions">
            <button type="button" onClick={turnCameraOff}>
              {t().cameraOff}
            </button>
            <button type="button" class="primary" onClick={() => dialog?.close()}>
              {t().close}
            </button>
          </div>
        </Show>
      </dialog>
    </aside>
  );
}
