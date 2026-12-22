import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { Reply, Request, Status } from "./client.ts";
import { openStore } from "./store.ts";

/** Longer than a reload takes to free the database. */
const BUSY_AFTER = 3000;

const send = (message: Reply | { status: Status }) => postMessage(message);

/** Only one tab at a time can use the files (ADR 0002). Waits for its turn. */
async function open() {
  const busy = setTimeout(() => send({ status: "busy" }), BUSY_AFTER);
  await new Promise<void>((resolve, reject) => {
    // Held until this worker ends.
    navigator.locks
      .request("bassup.db", () => {
        resolve();
        return new Promise(() => {});
      })
      .catch(reject);
  });
  clearTimeout(busy);
  const sqlite3 = await sqlite3InitModule();
  const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "bassup" });
  const db = new pool.OpfsSAHPoolDb("/bassup.db");
  db.exec("PRAGMA locking_mode=exclusive; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;");
  const store = openStore(db);
  send({ status: "ready" });
  return store;
}

const opened = open();
opened.catch((error) => {
  console.warn("Progress is not being saved:", error);
  send({ status: "failed" });
});

self.onmessage = async ({ data: { id, method, args } }: MessageEvent<Request>) => {
  try {
    const store = await opened;
    const call = store[method] as (...args: unknown[]) => unknown;
    send({ id, result: call(...args) });
  } catch (error) {
    send({ id, error: String(error) });
  }
};
