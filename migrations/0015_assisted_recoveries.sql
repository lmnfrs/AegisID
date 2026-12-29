-- Admin-issued assisted recovery (ADR 0011). One row per issued link, kept as history. token_hash
-- is the SHA-256 digest of the emailed token. Status is derived from the timestamps when read.
-- recovery_grants.assisted_recovery_id is NULL for self-service recovery.
CREATE TABLE assisted_recoveries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token_hash BLOB NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_by_name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  opened_at INTEGER,
  completed_at INTEGER,
  cancelled_at INTEGER,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX assisted_recoveries_by_tenant ON assisted_recoveries (tenant_id, created_at DESC, id DESC);
CREATE INDEX assisted_recoveries_by_user ON assisted_recoveries (tenant_id, user_id);

ALTER TABLE recovery_grants ADD COLUMN assisted_recovery_id TEXT;
