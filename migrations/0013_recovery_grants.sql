-- Single-use grants behind the recovery JWT (aud aegisid-recovery). POST /recover inserts one row
-- per issued token; the passkey replacement deletes it in the same batch that swaps credentials.
CREATE TABLE recovery_grants (
  jti TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX recovery_grants_by_expiry ON recovery_grants (expires_at);
