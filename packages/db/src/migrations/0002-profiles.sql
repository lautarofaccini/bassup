-- Only what belongs to a deleted profile can go. The tombstone stays.
DROP TRIGGER events_no_delete;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
WHEN old.type = 'profile.deleted' OR NOT EXISTS (
  SELECT 1 FROM events WHERE type = 'profile.deleted' AND profile_id = old.profile_id
)
BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
CREATE INDEX events_profile ON events (profile_id, type);

-- The derived tables are filled again from the events.
DELETE FROM meta WHERE key = 'projection';
DROP TABLE profiles;
CREATE TABLE profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  settings TEXT,
  created_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

-- The same person on several devices: every id leads to the oldest one.
CREATE TABLE aliases (id TEXT PRIMARY KEY, profile_id TEXT NOT NULL) STRICT, WITHOUT ROWID;

DROP TABLE attempts;
CREATE TABLE attempts (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  session_id TEXT,
  exercise_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  correct INTEGER NOT NULL,
  response_ms INTEGER,
  occurred_at INTEGER NOT NULL,
  -- Local day, counted from 1970.
  day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX attempts_exercise ON attempts (profile_id, exercise_id, occurred_at, correct, day);
CREATE INDEX attempts_item ON attempts (profile_id, item_key, correct);
