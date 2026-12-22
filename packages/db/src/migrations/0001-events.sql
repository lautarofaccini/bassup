-- The log: everything else can be rebuilt from it.
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  device_seq INTEGER NOT NULL,
  profile_id TEXT NOT NULL,
  session_id TEXT,
  type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  -- UTC, in milliseconds.
  occurred_at INTEGER NOT NULL,
  -- Minutes to add to get the local time.
  tz_offset_min INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  UNIQUE (device_id, device_seq)
) STRICT;

CREATE TRIGGER events_no_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;

-- Facts of this device: its id and the version of the derived tables.
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID;

-- Derived tables.
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
) STRICT, WITHOUT ROWID;

CREATE TABLE attempts (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  correct INTEGER NOT NULL,
  response_ms INTEGER,
  occurred_at INTEGER NOT NULL,
  -- Local day, counted from 1970.
  day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX attempts_exercise ON attempts (profile_id, exercise_id, occurred_at, correct, day);

CREATE TABLE skills (
  profile_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  box INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, item_key)
) STRICT, WITHOUT ROWID;
