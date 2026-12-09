CREATE TABLE voice_settings (
  owner_id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  deployment TEXT NOT NULL,
  voice TEXT NOT NULL,
  credentials TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
