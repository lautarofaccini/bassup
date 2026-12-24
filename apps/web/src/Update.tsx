import { isDesktop } from "@bassup/audio";
import { Show } from "solid-js";
import { t } from "./settings.ts";
import { checkUpdate, update, updateError, updateState, version } from "./update.ts";

/** One press installs the new version and opens the app again. */
export function UpdateButton() {
  return (
    <Show when={["ready", "installing", "failed"].includes(updateState())}>
      <div class="update">
        <Show when={updateState() !== "failed"} fallback={<UpdateFailed />}>
          <p>{t().updateStates.ready}</p>
        </Show>
        <button
          type="button"
          class="primary"
          disabled={updateState() === "installing"}
          onClick={update}
        >
          {updateState() === "installing" ? t().updating : t().update}
        </button>
      </div>
    </Show>
  );
}

function UpdateFailed() {
  return (
    <p class="error" role="alert">
      {t().updateFailed} <small>{updateError()}</small>
    </p>
  );
}

/** For the settings: which version it is, and a way to look for another one. */
export function VersionInfo() {
  return (
    <>
      <UpdateButton />
      <small>
        {t().version(version())}. {t().updateStates[updateState()]}{" "}
        {updateState() === "unknown" ? updateError() : ""}
      </small>
      <Show when={isDesktop() && ["latest", "unknown"].includes(updateState())}>
        <button type="button" onClick={() => void checkUpdate()}>
          {t().checkUpdate}
        </button>
      </Show>
    </>
  );
}
