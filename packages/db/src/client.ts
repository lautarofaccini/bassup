import type { Store } from "./store.ts";

/** "busy": another tab has the database. It becomes ready when that one closes. */
export type Status = "opening" | "busy" | "ready" | "failed";

type Method = Exclude<keyof Store, "rebuild">;

export interface Request {
  readonly id: number;
  readonly method: Method;
  readonly args: readonly unknown[];
}

export type Reply = { readonly id: number } & (
  | { readonly result: unknown }
  | { readonly error: string }
);

/** The store, from the main thread. Calls are answered in order. */
export type StoreClient = {
  [M in Method]: (...args: Parameters<Store[M]>) => Promise<ReturnType<Store[M]>>;
};

export function connectStore(onStatus: (status: Status) => void): StoreClient {
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const waiting = new Map<number, (reply: Reply) => void>();
  let calls = 0;
  worker.onerror = () => onStatus("failed");
  worker.onmessage = ({ data }: MessageEvent<Reply | { status: Status }>) => {
    if ("status" in data) return onStatus(data.status);
    waiting.get(data.id)?.(data);
    waiting.delete(data.id);
  };
  const call = (method: Method, args: readonly unknown[]) =>
    new Promise((resolve, reject) => {
      const id = ++calls;
      waiting.set(id, (reply) =>
        "error" in reply ? reject(new Error(reply.error)) : resolve(reply.result),
      );
      worker.postMessage({ id, method, args } satisfies Request);
    });
  const bind =
    (method: Method) =>
    (...args: unknown[]) =>
      call(method, args);
  return {
    append: bind("append"),
    profiles: bind("profiles"),
    exportProfile: bind("exportProfile"),
    importBackup: bind("importBackup"),
    overview: bind("overview"),
    history: bind("history"),
    journey: bind("journey"),
    skills: bind("skills"),
    lastStep: bind("lastStep"),
    tempos: bind("tempos"),
  } as StoreClient;
}
