-- Requests for assisted recovery from signed-out users. At most one row per user; a closed request
-- is deleted. Expiry is derived from created_at when read.
CREATE TABLE recovery_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX recovery_requests_by_tenant ON recovery_requests (tenant_id, created_at, id);
