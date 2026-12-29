-- Optional profile and session display metadata; existing records remain valid.
ALTER TABLE users ADD COLUMN full_name TEXT;
ALTER TABLE tenants ADD COLUMN description TEXT;
ALTER TABLE tenants ADD COLUMN status TEXT CHECK (status IN ('active', 'inactive'));
ALTER TABLE credentials ADD COLUMN nickname TEXT;
ALTER TABLE sessions ADD COLUMN credential_id TEXT;
ALTER TABLE sessions ADD COLUMN country TEXT;
ALTER TABLE sessions ADD COLUMN authenticator_attachment TEXT CHECK (authenticator_attachment IN ('platform', 'cross-platform'));
ALTER TABLE sessions ADD COLUMN last_client_id TEXT;
