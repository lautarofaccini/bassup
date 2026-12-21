import sqlite3InitModule from "/sqlite/index.mjs";

let db;
const INSERT = `INSERT INTO events
  (id, device_id, device_seq, profile_id, session_id, type, schema_version, occurred_at, tz_offset_min, payload)
  VALUES (?, 'dev-1', ?, ?, ?, 'attempt.recorded', 1, ?, -180, ?)`;
const RESULTS = ["correct", "correct", "correct", "wrong_note", "wrong_octave", "timeout"];

function row(seq) {
  const payload = {
    itemKey: `s${(seq >> 2) % 4}:f${(seq >> 4) % 21}`,
    expected: { midi: 28 + (seq % 40), string: seq % 4 },
    detected: { midi: 28 + (seq % 40), cents: (seq % 50) - 25, clarity: 0.95 },
    responseMs: 400 + ((seq * 37) % 2600),
    stringSource: "imposed",
    detectorVersion: "0.0.0",
    outcome: RESULTS[(seq * 13) % RESULTS.length],
  };
  const id = crypto.randomUUID();
  return [id, seq, `p${seq % 3}`, `s${seq >> 6}`, 1.79e12 + seq * 3000, JSON.stringify(payload)];
}

async function open({ vfs, journal }) {
  const t0 = performance.now();
  const sqlite3 = await sqlite3InitModule();
  const t1 = performance.now();
  if (vfs === "opfs-sahpool") {
    const pool = await sqlite3.installOpfsSAHPoolVfs({ name: vfs });
    db = new pool.OpfsSAHPoolDb("/bassup.db");
  } else {
    db = new sqlite3.oo1.DB({ filename: "/bassup.db", flags: "c", vfs });
  }
  if (journal === "wal") db.exec("PRAGMA locking_mode=exclusive; PRAGMA journal_mode=wal;");
  db.exec(`PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, device_id TEXT NOT NULL, device_seq INTEGER NOT NULL,
      profile_id TEXT, session_id TEXT, type TEXT NOT NULL, schema_version INTEGER NOT NULL,
      occurred_at INTEGER NOT NULL, tz_offset_min INTEGER NOT NULL,
      payload TEXT NOT NULL CHECK (json_valid(payload)),
      UNIQUE (device_id, device_seq)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS events_profile ON events (profile_id, type, occurred_at);
    CREATE TABLE IF NOT EXISTS attempts (
      event_id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, item_key TEXT NOT NULL,
      correct INTEGER NOT NULL, response_ms INTEGER NOT NULL
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS attempts_item
      ON attempts (profile_id, item_key, correct, response_ms);
    CREATE TRIGGER IF NOT EXISTS events_project AFTER INSERT ON events
      WHEN new.type = 'attempt.recorded' BEGIN
      INSERT INTO attempts VALUES (new.id, new.profile_id, new.payload ->> 'itemKey',
        (new.payload ->> 'outcome') = 'correct', new.payload ->> 'responseMs');
    END;
    CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
      BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;`);
  const count = db.selectValue("SELECT count(*) FROM events");
  return {
    count,
    wasmMs: t1 - t0,
    totalMs: performance.now() - t0,
    journal: db.selectValue("PRAGMA journal_mode"),
    version: sqlite3.version.libVersion,
  };
}

const ops = {
  open,
  bulk({ n }) {
    const t0 = performance.now();
    db.transaction(() => {
      const stmt = db.prepare(INSERT);
      for (let i = 1; i <= n; i++) stmt.bind(row(i)).stepReset();
      stmt.finalize();
    });
    return performance.now() - t0;
  },
  inserts({ n }) {
    let seq = db.selectValue("SELECT max(device_seq) FROM events") ?? 0;
    const stmt = db.prepare(INSERT);
    const times = [];
    for (let i = 0; i < n; i++) {
      const values = row(++seq);
      const t0 = performance.now();
      stmt.bind(values).stepReset();
      times.push(performance.now() - t0);
    }
    stmt.finalize();
    return times;
  },
  stats({ n, derived }) {
    const times = [];
    let rows = 0;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      rows = db.selectArrays(
        derived
          ? `SELECT item_key, count(*), avg(correct), avg(response_ms)
             FROM attempts WHERE profile_id = ? GROUP BY item_key ORDER BY 3`
          : `SELECT payload ->> 'itemKey' AS item, count(*),
           avg((payload ->> 'outcome') = 'correct'), avg(payload ->> 'responseMs')
         FROM events WHERE profile_id = ? AND type = 'attempt.recorded'
         GROUP BY item ORDER BY 3`,
        [`p${i % 3}`],
      ).length;
      times.push(performance.now() - t0);
    }
    return { times, rows };
  },
  /** Commits forever, reporting each commit, until the browser is killed. */
  async hammer() {
    let seq = db.selectValue("SELECT max(device_seq) FROM events") ?? 0;
    const stmt = db.prepare(INSERT);
    for (;;) {
      stmt.bind(row(++seq)).stepReset();
      postMessage({ ack: seq });
      if (seq % 20 === 0) await new Promise((r) => setTimeout(r));
    }
  },
  /** The projection must be rebuildable from the log alone. */
  rebuild() {
    const digest =
      "SELECT count(*) || ':' || total(response_ms) || ':' || total(correct) FROM attempts";
    const before = db.selectValue(digest);
    const t0 = performance.now();
    db.exec(`BEGIN; DELETE FROM attempts;
      INSERT INTO attempts SELECT id, profile_id, payload ->> 'itemKey',
        (payload ->> 'outcome') = 'correct', payload ->> 'responseMs'
      FROM events WHERE type = 'attempt.recorded'; COMMIT;`);
    return { ms: performance.now() - t0, same: before === db.selectValue(digest) };
  },
  check() {
    const [count, max] = db.selectArray("SELECT count(*), max(device_seq) FROM events");
    return { count, max: max ?? 0, integrity: db.selectValue("PRAGMA integrity_check") };
  },
  immutable() {
    try {
      db.exec("UPDATE events SET type = 'x'");
      return false;
    } catch {
      return true;
    }
  },
};

self.onmessage = async ({ data: { op, args } }) => {
  try {
    postMessage({ result: await ops[op](args) });
  } catch (e) {
    postMessage({ error: String(e?.message ?? e) });
  }
};
