interface Kept {
  readonly id: string;
  readonly profileId: string;
  /** In milliseconds. */
  readonly at: number;
}

/**
 * Things of a profile that do not go to the progress database: they would make every
 * backup huge.
 */
export function createStore<Item extends Kept>(name: string, store: string) {
  function open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        const created = request.result.createObjectStore(store, { keyPath: "id" });
        created.createIndex("profileId", "profileId");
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
        const transaction = db.transaction(store, mode);
        const request = action(transaction.objectStore(store));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }

  const remove = (id: string) => run("readwrite", (store) => store.delete(id));
  /** The latest first. */
  async function of(profileId: string): Promise<Item[]> {
    const all = await run<Item[]>("readonly", (store) =>
      store.index("profileId").getAll(profileId),
    );
    return all.sort((a, b) => b.at - a.at);
  }
  return {
    save: (item: Item) => run("readwrite", (store) => store.put(item)),
    remove,
    of,
    async removeAll(profileId: string) {
      for (const { id } of await of(profileId)) await remove(id);
    },
  };
}
