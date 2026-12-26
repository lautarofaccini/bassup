import { isDesktop } from "@bassup/audio";
import { invoke } from "@tauri-apps/api/core";
import { platform } from "./platform.ts";

export interface FileToSave {
  readonly name: string;
  readonly blob: Blob;
}

/** Without a window to choose a folder, the browser decides where. */
type PickFolder = (options: {
  id: string;
  mode: "readwrite";
}) => Promise<FileSystemDirectoryHandle>;
const pickFolder = () =>
  (window as unknown as { showDirectoryPicker?: PickFolder }).showDirectoryPicker;

/** Where the files ended up. Null when the player changed their mind. */
export type Saved = { readonly folder: string | null } | null;

const wasCancelled = (error: unknown) => (error as Error).name === "AbortError";

/** The folder that the desktop app remembers, if any. */
export const savedFolder = (): Promise<string | null> =>
  isDesktop() ? invoke<string | null>("save_folder") : Promise.resolve(null);

/** Asks for the folder where the desktop app saves from now on. */
export const chooseFolder = (): Promise<string | null> =>
  invoke<string | null>("save_folder_choose");

/** Files that are made once there is where to put them. */
export type Files = readonly FileToSave[] | (() => AsyncIterable<FileToSave>);

/** Asks where, except the desktop app once it knows. */
export async function saveFiles(wanted: Files): Promise<Saved> {
  const files = typeof wanted === "function" ? wanted() : wanted;
  if (isDesktop()) {
    const folder = (await savedFolder()) ?? (await chooseFolder());
    if (!folder) return null;
    for await (const { name, blob } of files) {
      await invoke("save_file", await blob.arrayBuffer(), { headers: { name } });
    }
    return { folder };
  }
  const pick = platform() === "web" ? pickFolder() : undefined;
  if (pick) {
    try {
      const folder = await pick({ id: "bassup", mode: "readwrite" });
      for await (const { name, blob } of files) {
        const file = await folder.getFileHandle(name, { create: true });
        await blob.stream().pipeTo(await file.createWritable());
      }
      return { folder: folder.name };
    } catch (error) {
      if (wasCancelled(error)) return null;
      throw error;
    }
  }
  for await (const { name, blob } of files) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
  return { folder: null };
}

const toShare = (files: readonly FileToSave[]): ShareData => ({
  files: files.map(
    ({ name, blob }) => new File([blob], name, { type: blob.type.split(";")[0] ?? "" }),
  ),
});

/** Phones send files straight to another application, or to a computer nearby. */
export const canShare = (files: readonly FileToSave[]): boolean =>
  (platform() === "android" || platform() === "ios") &&
  navigator.canShare?.(toShare(files)) === true;

/** False when the player changed their mind. */
export async function shareFiles(files: readonly FileToSave[]): Promise<boolean> {
  try {
    await navigator.share(toShare(files));
    return true;
  } catch (error) {
    if (wasCancelled(error)) return false;
    throw error;
  }
}

/** Two recordings of the same thing do not replace each other. */
export function timestamp(now = new Date()): string {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
}
