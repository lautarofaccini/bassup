import { registerSW } from "virtual:pwa-register";
import { isDesktop } from "@bassup/audio";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import { BUILD } from "./platform.ts";

/** `failed` can be tried again. The web only tells when it is `ready`. */
export type UpdateState =
  "none" | "checking" | "latest" | "unknown" | "ready" | "installing" | "failed";
const [updateState, setUpdateState] = createSignal<UpdateState>("none");
const [version, setVersion] = createSignal(BUILD);

export { updateState, version };

/** Works without internet from the second visit. The desktop app always does. */
const apply = isDesktop() ? null : registerSW({ onNeedRefresh: () => setUpdateState("ready") });

if (isDesktop()) {
  getVersion().then(setVersion, console.warn);
  setUpdateState("checking");
  invoke<string | null>("update_check").then(
    (found) => setUpdateState(found ? "ready" : "latest"),
    (error) => {
      console.warn(error); // Without internet it cannot know.
      setUpdateState("unknown");
    },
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
