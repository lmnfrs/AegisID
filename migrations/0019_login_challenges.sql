-- Challenges for tenant-neutral sign-in (ADR 0014). webauthn_challenges needs a tenant, and this
-- route does not know one until the passkey has been presented.
CREATE TABLE login_challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX login_challenges_by_expiry ON login_challenges (expires_at);

-- Tenant-neutral sign-in looks a credential up without its tenant_id, the leading primary key column.
CREATE INDEX credentials_by_id ON credentials (id);
