import { Show } from "solid-js";
import { Icon } from "./icons.tsx";
import { canInstall } from "./platform.ts";
import { setSettings, settings, t } from "./settings.ts";

/** Always the latest version. */
const INSTALLER = "/desktop/Bassup-setup.exe";

function DownloadLink() {
  return (
    <a class="button" href={INSTALLER} download="Bassup-setup.exe">
      <Icon name="download" />
      {t().download}
    </a>
  );
}

/** For the settings, where it can always be found. */
export function Download() {
  return (
    <Show when={canInstall()}>
      <DownloadLink />
    </Show>
  );
}

/** Recommends the desktop app until it is closed. */
export function DownloadOffer() {
  return (
    <Show when={canInstall() && settings.offersDesktop}>
      <div class="update">
        <p>{t().desktopIsFaster}</p>
        <DownloadLink />
        <button
          type="button"
          class="icon-button"
          aria-label={t().close}
          onClick={() => setSettings("offersDesktop", false)}
        >
          <Icon name="close" />
        </button>
      </div>
    </Show>
  );
}
