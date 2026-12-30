CREATE TABLE keys (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('agent', 'full')),
  hash TEXT NOT NULL UNIQUE,
  hint TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX keys_by_workspace ON keys (workspace, created_at);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  outside_id TEXT,
  agent TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  input TEXT,
  output TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  problem TEXT,
  steps INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  UNIQUE (workspace, outside_id)
);
CREATE INDEX runs_by_time ON runs (workspace, started_at);
CREATE INDEX runs_by_status ON runs (workspace, status, started_at);
CREATE INDEX runs_open ON runs (status, started_at);

CREATE TABLE steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  outside_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('model', 'tool', 'note')),
  name TEXT NOT NULL,
  input TEXT,
  output TEXT,
  problem TEXT,
  tokens INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  duration INTEGER NOT NULL DEFAULT 0,
  UNIQUE (run_id, outside_id)
);
CREATE INDEX steps_by_run ON steps (run_id, started_at, id);

CREATE TABLE tests (
  id TEXT PRIMARY KEY,
  workspace TEXT NOT NULL,
  name TEXT NOT NULL,
  run_id TEXT,
  url TEXT NOT NULL,
  input TEXT NOT NULL,
  checks TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'passed', 'failed')),
  output TEXT,
  missed TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  ran_at INTEGER
);
CREATE INDEX tests_by_workspace ON tests (workspace, created_at);
