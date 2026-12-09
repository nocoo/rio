CREATE TABLE gateways (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  machine TEXT NOT NULL,
  profile TEXT NOT NULL,
  url TEXT NOT NULL,
  credentials TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unverified',
  verified_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX gateways_owner ON gateways(owner_id);

CREATE TABLE conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  gateway_id TEXT NOT NULL REFERENCES gateways(id),
  session_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(gateway_id, session_id)
);

CREATE INDEX conversations_owner ON conversations(owner_id, updated_at DESC);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  request_id TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  pending_input TEXT,
  hermes_id TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  events_claimed INTEGER NOT NULL DEFAULT 0,
  output TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(conversation_id, request_id)
);

CREATE UNIQUE INDEX runs_one_active_per_conversation ON runs(conversation_id)
WHERE status IN ('queued', 'running', 'waiting_for_approval', 'stopping');

CREATE INDEX runs_owner ON runs(owner_id, conversation_id);
