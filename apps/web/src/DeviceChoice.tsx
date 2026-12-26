import { createResource, For, onCleanup, Show } from "solid-js";
import {
  chooseDevice,
  chosenAmong,
  type DeviceKind,
  type Devices,
  findDevices,
} from "./devices.ts";
import { t } from "./settings.ts";

/** Which microphone or camera is used. */
export function DeviceChoice(props: { kind: DeviceKind }) {
  const { kind } = props;
  const [devices, { refetch }] = createResource<Devices>(() => findDevices(kind), {
    initialValue: [],
  });
  const again = () => void refetch();
  navigator.mediaDevices?.addEventListener("devicechange", again);
  onCleanup(() => navigator.mediaDevices?.removeEventListener("devicechange", again));

  async function allow() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === "camera" ? { video: true } : { audio: true },
      );
      for (const track of stream.getTracks()) track.stop();
    } catch (error) {
      console.warn(error); // Without the permission there is nothing to choose from.
    }
    again();
  }
  const name = () => (kind === "camera" ? t().whichCamera : t().whichMicrophone);
  /** What was chosen may be unplugged. */
  const chosen = () => chosenAmong(kind, devices());
  return (
    <Show
      when={devices().length > 0}
      fallback={
        <Show when={!devices.loading}>
          <button type="button" class="device-choice" aria-label={name()} onClick={allow}>
            {t().choose}
          </button>
        </Show>
      }
    >
      <select
        class="device-choice"
        aria-label={name()}
        onChange={({ currentTarget: { value } }) =>
          chooseDevice(kind, value, devices().find(([id]) => id === value)?.[1] ?? "")
        }
      >
        <option value="" selected={chosen() === ""}>
          {t().systemDefault}
        </option>
        <For each={devices()}>
          {([id, label]) => (
            <option value={id} selected={id === chosen()}>
              {label}
            </option>
          )}
        </For>
      </select>
    </Show>
  );
}
