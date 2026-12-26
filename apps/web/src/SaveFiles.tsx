import { isDesktop } from "@bassup/audio";
import { createResource, createSignal, Show } from "solid-js";
import {
  canShare,
  chooseFolder,
  type FileToSave,
  savedFolder,
  saveFiles,
  shareFiles,
} from "./files.ts";
import { t } from "./settings.ts";

/** The buttons to take everything out of the app at once. */
export function SaveFiles(props: {
  files: () => readonly FileToSave[];
  /** Instead of `files` for a folder: they take a while to make, and cannot be shared. */
  slow?: () => AsyncIterable<FileToSave>;
}) {
  const [message, setMessage] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [folder, { mutate }] = createResource(savedFolder);

  async function run(action: () => Promise<string | null>) {
    if (busy()) return;
    setBusy(true);
    setMessage("");
    try {
      const done = await action();
      if (done === null) return;
      setMessage(done);
    } catch (error) {
      console.error(error);
      setMessage(t().saveFailed);
    } finally {
      setBusy(false);
    }
  }
  const save = () =>
    run(async () => {
      const saved = await saveFiles(props.slow ?? props.files());
      if (!saved) return null;
      if (isDesktop()) mutate(saved.folder);
      return saved.folder ? t().savedIn(saved.folder) : t().saved;
    });
  const share = () => run(async () => ((await shareFiles(props.files())) ? t().shared : null));

  return (
    <>
      <Show
        when={!props.slow && canShare(props.files())}
        fallback={
          <button type="button" class="primary" disabled={busy()} onClick={save}>
            {t().saveAll}
          </button>
        }
      >
        <button type="button" class="primary" disabled={busy()} onClick={share}>
          {t().share}
        </button>
        <button type="button" disabled={busy()} onClick={save}>
          {t().saveAll}
        </button>
      </Show>
      <Show when={folder()}>
        <button
          type="button"
          disabled={busy()}
          onClick={async () => mutate((await chooseFolder()) ?? folder())}
        >
          {t().changeFolder}
        </button>
      </Show>
      <small role="status">{message() || (folder() ? t().savesIn(folder() ?? "") : "")}</small>
    </>
  );
}
