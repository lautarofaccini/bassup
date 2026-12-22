-- Runs with metronome. The derived tables are filled again from the events.
DELETE FROM meta WHERE key = 'projection';
CREATE TABLE runs (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  bpm INTEGER NOT NULL,
  clean INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX runs_exercise ON runs (profile_id, exercise_id, occurred_at);
