import { Show } from "solid-js";
import { Named } from "./fields.tsx";
import { Icon } from "./icons.tsx";
import { canInstall } from "./platform.ts";
import { setSettings, settings, t } from "./settings.ts";

/** Always the latest version. */
const INSTALLER = "/desktop/Bassup-setup.exe";

function DownloadLink(props: { hint?: string }) {
  return (
    <a class="button" href={INSTALLER} download="Bassup-setup.exe">
      <Icon name="download" />
      <span>
        <Named name={t().download} hint={props.hint} />
      </span>
    </a>
  );
}

/** For the settings, where it can always be found. */
export function Download() {
  return (
    <Show when={canInstall()}>
      <DownloadLink hint={t().hints.download} />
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
