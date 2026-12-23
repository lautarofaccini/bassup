-- Exercises passed and practice without a microphone. The derived tables are
-- filled again from the events.
DELETE FROM meta WHERE key = 'projection';
CREATE TABLE passed (
  profile_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  passed_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, exercise_id)
) STRICT, WITHOUT ROWID;
CREATE TABLE followed (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  questions INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL,
  -- Local day, counted from 1970.
  day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX followed_exercise ON followed (profile_id, exercise_id, occurred_at);
