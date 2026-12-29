-- Pending setup never changes the active recovery factor until confirmation.
CREATE TABLE pending_totp (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  secret_enc BLOB NOT NULL,
  session_id_hash BLOB NOT NULL REFERENCES sessions (id_hash) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX pending_totp_by_session ON pending_totp (session_id_hash);
