-- Each instrument has its own progress. The derived tables are filled again
-- from the events.
DELETE FROM meta WHERE key = 'projection';

DROP TABLE sessions;
CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER
) STRICT, WITHOUT ROWID;

DROP TABLE attempts;
CREATE TABLE attempts (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  session_id TEXT,
  exercise_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  correct INTEGER NOT NULL,
  response_ms INTEGER,
  occurred_at INTEGER NOT NULL,
  -- Local day, counted from 1970.
  day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX attempts_exercise
  ON attempts (profile_id, instrument, exercise_id, occurred_at, correct, day);
CREATE INDEX attempts_item ON attempts (profile_id, instrument, item_key, correct);

DROP TABLE skills;
CREATE TABLE skills (
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  item_key TEXT NOT NULL,
  box INTEGER NOT NULL,
  due_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, instrument, item_key)
) STRICT, WITHOUT ROWID;

DROP TABLE runs;
CREATE TABLE runs (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  bpm INTEGER NOT NULL,
  clean INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX runs_exercise ON runs (profile_id, instrument, exercise_id, occurred_at);

DROP TABLE passed;
CREATE TABLE passed (
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  passed_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, instrument, exercise_id)
) STRICT, WITHOUT ROWID;

DROP TABLE followed;
CREATE TABLE followed (
  event_id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  exercise_id TEXT NOT NULL,
  questions INTEGER NOT NULL,
  ms INTEGER NOT NULL,
  occurred_at INTEGER NOT NULL,
  -- Local day, counted from 1970.
  day INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX followed_exercise ON followed (profile_id, instrument, exercise_id, occurred_at);

DROP TABLE assessed;
CREATE TABLE assessed (
  profile_id TEXT NOT NULL,
  instrument TEXT NOT NULL,
  discipline TEXT NOT NULL,
  assessed_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, instrument, discipline)
) STRICT, WITHOUT ROWID;
