CREATE TABLE IF NOT EXISTS harness_versions (
  version TEXT PRIMARY KEY,
  parent TEXT,
  status TEXT NOT NULL CHECK (status IN ('candidate','rejected','pending','active','retired')),
  content_hash TEXT NOT NULL,
  rationale TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL REFERENCES harness_versions(version),
  kind TEXT NOT NULL CHECK (kind IN ('live','eval')),
  method_id TEXT NOT NULL,
  tier INTEGER NOT NULL,
  model TEXT NOT NULL,
  input_json TEXT NOT NULL,
  output_json TEXT,
  status TEXT NOT NULL,          -- SDK result subtype, or 'crashed'
  session_id TEXT,
  num_turns INTEGER,
  duration_ms INTEGER,
  cost_usd REAL,                 -- SDK client-side estimate, router included
  input_tokens INTEGER,
  output_tokens INTEGER,
  cache_read_tokens INTEGER,
  cache_write_tokens INTEGER,
  model_usage_json TEXT,
  started_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS run_events (
  run_id TEXT NOT NULL REFERENCES runs(id),
  seq INTEGER NOT NULL,
  type TEXT NOT NULL,            -- route, assistant, tool_call, tool_result, tool_error, stop
  tool_name TEXT,
  payload_json TEXT NOT NULL,
  duration_ms INTEGER,
  at TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);

CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  kind TEXT NOT NULL CHECK (kind IN ('thumbs_up','failure','correction','auto_error')),
  expected TEXT,
  compiled_eval_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eval_runs (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL REFERENCES harness_versions(version),
  baseline_version TEXT,
  suite_hash TEXT NOT NULL,
  verdict TEXT CHECK (verdict IN ('pass','fail','incomplete')),
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eval_results (
  eval_run_id TEXT NOT NULL REFERENCES eval_runs(id),
  case_id TEXT NOT NULL,
  case_hash TEXT NOT NULL,
  trial INTEGER NOT NULL,
  run_id TEXT NOT NULL REFERENCES runs(id),
  passed INTEGER NOT NULL,
  detail_json TEXT NOT NULL,
  PRIMARY KEY (eval_run_id, case_id, trial)
);
