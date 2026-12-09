CREATE TABLE activity_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  subject_user_id TEXT,
  kind TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  country TEXT,
  passkey_name TEXT,
  authenticator_attachment TEXT CHECK (authenticator_attachment IN ('platform', 'cross-platform')),
  service_id TEXT,
  service_name TEXT,
  sign_in_id TEXT
);

CREATE INDEX activity_events_by_tenant ON activity_events (tenant_id, created_at DESC, id DESC);
CREATE INDEX activity_events_by_subject ON activity_events (tenant_id, subject_user_id, created_at DESC, id DESC);
CREATE INDEX activity_events_by_sign_in ON activity_events (tenant_id, sign_in_id, created_at DESC, id DESC)
  WHERE kind = 'oidc_authorized';

-- Correlate OIDC authorization with the durable sign-in without storing the cookie in the log.
ALTER TABLE sessions ADD COLUMN sign_in_event_id TEXT;
