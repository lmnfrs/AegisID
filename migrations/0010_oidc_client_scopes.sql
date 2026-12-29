-- Keep existing public client IDs and authorization codes. Give every client a stable UUID.
ALTER TABLE oidc_clients ADD COLUMN client_uuid TEXT NOT NULL DEFAULT '';

UPDATE oidc_clients
SET client_uuid = lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) ||
    '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
    substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))), 2) ||
    '-' || lower(hex(randomblob(6)));

CREATE UNIQUE INDEX oidc_clients_by_uuid ON oidc_clients (tenant_id, client_uuid);

CREATE TABLE oidc_scopes (
  scope_id INTEGER PRIMARY KEY CHECK (scope_id >= 0),
  name TEXT NOT NULL UNIQUE
);

INSERT INTO oidc_scopes (scope_id, name) VALUES (0, 'openid'), (1, 'profile'), (2, 'email');

CREATE TABLE oidc_client_scopes (
  tenant_id TEXT NOT NULL,
  client_uuid TEXT NOT NULL,
  scope_id INTEGER NOT NULL REFERENCES oidc_scopes (scope_id),
  PRIMARY KEY (tenant_id, client_uuid, scope_id),
  FOREIGN KEY (tenant_id, client_uuid) REFERENCES oidc_clients (tenant_id, client_uuid) ON DELETE CASCADE
);

INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id)
SELECT c.tenant_id, c.client_uuid, s.scope_id FROM oidc_clients c CROSS JOIN oidc_scopes s;

-- Preserve compatibility with direct inserts that omit the UUID and scope assignments.
CREATE TRIGGER oidc_clients_initialize_scope_policy
AFTER INSERT ON oidc_clients
BEGIN
  UPDATE oidc_clients
  SET client_uuid = lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) ||
      '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
      substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))), 2) ||
      '-' || lower(hex(randomblob(6)))
  WHERE tenant_id = NEW.tenant_id AND client_id = NEW.client_id AND client_uuid = '';

  INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id)
  SELECT c.tenant_id, c.client_uuid, s.scope_id FROM oidc_clients c CROSS JOIN oidc_scopes s
  WHERE c.tenant_id = NEW.tenant_id AND c.client_id = NEW.client_id AND s.scope_id IN (0, 1, 2);
END;

CREATE TRIGGER oidc_clients_keep_uuid
BEFORE UPDATE OF client_uuid ON oidc_clients
WHEN OLD.client_uuid <> '' AND NEW.client_uuid <> OLD.client_uuid
BEGIN
  SELECT RAISE(ABORT, 'OIDC client UUID is immutable');
END;
