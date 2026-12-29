-- Admin-issued enrollment invitations (ADR 0010). One per user: reissuing replaces the row, and
-- completing enrollment deletes it. token_hash and tx_hash are SHA-256 digests of the raw tokens.
-- The pending passkey and TOTP secret stay here until both are verified, then move to credentials
-- and users in one batch.
CREATE TABLE enrollment_invitations (
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  token_hash BLOB NOT NULL UNIQUE,
  email TEXT NOT NULL,
  created_by TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  tx_hash BLOB UNIQUE,
  tx_expires_at INTEGER,
  credential_id TEXT,
  public_key BLOB,
  counter INTEGER,
  transports TEXT,
  nickname TEXT,
  totp_secret_enc BLOB,
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX enrollment_invitations_by_expiry ON enrollment_invitations (expires_at);
