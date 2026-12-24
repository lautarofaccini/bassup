import type { TabNote, Tuning } from "@bassup/core";

/** A part of an improvisation that the player chose to keep. */
export interface Clip {
  readonly id: string;
  readonly profileId: string;
  /** When it was played, in milliseconds. */
  readonly at: number;
  readonly name: string;
  readonly bpm: number;
  readonly bars: number;
  readonly notes: readonly TabNote[];
  readonly tuning: Tuning;
  /** WAV. Null when only the tablature was kept. */
  readonly audio: Blob | null;
  /** Second of the audio where the first bar starts. */
  readonly lead: number;
}

const NAME = "bassup-clips";
const STORE = "clips";

/** The sound does not go to the progress database: it would make every backup huge. */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("profileId", "profileId");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const saveClip = (clip: Clip) => run("readwrite", (store) => store.put(clip));
export const deleteClip = (id: string) => run("readwrite", (store) => store.delete(id));

/** The latest first. */
export async function clipsOf(profileId: string): Promise<Clip[]> {
  const all = await run<Clip[]>("readonly", (store) => store.index("profileId").getAll(profileId));
  return all.sort((a, b) => b.at - a.at);
}

export async function deleteClips(profileId: string) {
  for (const { id } of await clipsOf(profileId)) await deleteClip(id);
}
