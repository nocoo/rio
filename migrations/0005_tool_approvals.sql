ALTER TABLE gateways ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'ask' CHECK (approval_mode IN ('ask', 'auto'));
ALTER TABLE runs ADD COLUMN approval_mode TEXT NOT NULL DEFAULT 'ask' CHECK (approval_mode IN ('ask', 'auto'));

CREATE TABLE run_approvals (
  run_id TEXT NOT NULL REFERENCES runs(id),
  request_id TEXT NOT NULL,
  choice TEXT NOT NULL CHECK (choice IN ('once', 'deny')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'confirmed', 'uncertain')),
  attempted_at INTEGER NOT NULL,
  PRIMARY KEY (run_id, request_id)
);
