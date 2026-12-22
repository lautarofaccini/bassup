import { registerSW } from "virtual:pwa-register";
import { isDesktop } from "@bassup/audio";
import { createSignal } from "solid-js";

const [updateReady, setUpdateReady] = createSignal(false);

export { updateReady };

/** Works without internet from the second visit. The desktop app always does. */
const apply = isDesktop() ? null : registerSW({ onNeedRefresh: () => setUpdateReady(true) });

/** Never by itself: it reloads, and somebody could be playing. */
export const update = () => void apply?.(true);
