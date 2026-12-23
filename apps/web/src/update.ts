import { registerSW } from "virtual:pwa-register";
import { isDesktop } from "@bassup/audio";
import { invoke } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";

/** `failed` can be tried again. */
type State = "none" | "ready" | "installing" | "failed";
const [updateState, setUpdateState] = createSignal<State>("none");

export { updateState };

/** Works without internet from the second visit. The desktop app always does. */
const apply = isDesktop() ? null : registerSW({ onNeedRefresh: () => setUpdateState("ready") });

if (isDesktop()) {
  invoke<string | null>("update_check").then(
    (version) => version && setUpdateState("ready"),
    console.warn, // Without internet there is nothing to install.
  );
}

/** Never by itself: it starts the app again, and somebody could be playing. */
export function update() {
  if (apply) return void apply(true);
  setUpdateState("installing");
  invoke("update_install").catch((error) => {
    console.warn(error);
    setUpdateState("failed");
  });
}
