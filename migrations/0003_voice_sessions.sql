CREATE TABLE voice_sessions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  status TEXT NOT NULL DEFAULT 'starting',
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX voice_one_active_per_owner ON voice_sessions(owner_id)
WHERE status IN ('starting', 'active', 'closing');

CREATE INDEX voice_sessions_conversation ON voice_sessions(conversation_id, created_at);

ALTER TABLE runs ADD COLUMN voice_session_id TEXT REFERENCES voice_sessions(id);
ALTER TABLE runs ADD COLUMN display_input TEXT;
