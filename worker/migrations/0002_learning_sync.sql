CREATE TABLE IF NOT EXISTS learning_sync (
  subject_hash TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
