-- Apps can be disabled; existing apps stay active.
ALTER TABLE oidc_clients ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled'));
