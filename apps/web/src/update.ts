import { registerSW } from "virtual:pwa-register";
import { isDesktop } from "@bassup/audio";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import { BUILD } from "./platform.ts";

/** `failed` can be tried again. The web only tells when it is `ready`. */
export type UpdateState =
  "none" | "checking" | "latest" | "unknown" | "downloading" | "ready" | "installing" | "failed";
const [updateState, setUpdateState] = createSignal<UpdateState>("none");
const [version, setVersion] = createSignal(BUILD);
/** What went wrong, to report it. */
const [updateError, setUpdateError] = createSignal("");

export { updateError, updateState, version };

/** How often the desktop app looks for a new version. */
const EVERY = 30 * 60_000;

/** Works without internet from the second visit. The desktop app always does. */
const apply = isDesktop() ? null : registerSW({ onNeedRefresh: () => setUpdateState("ready") });

if (isDesktop()) {
  getVersion().then(setVersion, console.warn);
  void checkUpdate();
  setInterval(() => void checkUpdate(), EVERY);
  addEventListener("online", () => void checkUpdate());
}

/** Looks for a new version and downloads it, while the app is used. */
export async function checkUpdate(): Promise<void> {
  const before = updateState();
  if (["checking", "downloading", "installing"].includes(before)) return;
  // The button does not go away while it looks for an even newer one.
  if (before !== "ready") setUpdateState("checking");
  try {
    const found = await invoke<string | null>("update_check");
    if (found && before !== "ready") setUpdateState("downloading");
    if (found) await invoke("update_download");
    if (updateState() !== "installing") setUpdateState(found ? "ready" : "latest");
  } catch (error) {
    console.warn(error);
    if (before === "ready") return;
    setUpdateError(String(error)); // Without internet it cannot know.
    setUpdateState("unknown");
  }
}

/** Never by itself: it starts the app again, and somebody could be playing. */
export function update() {
  if (apply) return void apply(true);
  setUpdateState("installing");
  invoke("update_install").catch((error) => {
    console.warn(error);
    setUpdateError(String(error));
    setUpdateState("failed");
  });
}
