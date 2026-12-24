-- Evaluations of each discipline. The derived tables are filled again from the
-- events.
DELETE FROM meta WHERE key = 'projection';
CREATE TABLE assessed (
  profile_id TEXT NOT NULL,
  discipline TEXT NOT NULL,
  assessed_at INTEGER NOT NULL,
  PRIMARY KEY (profile_id, discipline)
) STRICT, WITHOUT ROWID;
