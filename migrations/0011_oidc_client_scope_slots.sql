-- Backfill each slot to the old global ID so existing codes and tokens keep their meaning.
ALTER TABLE oidc_client_scopes ADD COLUMN scope_slot INTEGER NOT NULL DEFAULT 0
  CHECK (typeof(scope_slot) = 'integer' AND scope_slot BETWEEN 0 AND 63);
ALTER TABLE oidc_client_scopes ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1));

UPDATE oidc_client_scopes SET scope_slot = scope_id;
CREATE UNIQUE INDEX oidc_client_scopes_by_slot ON oidc_client_scopes (tenant_id, client_uuid, scope_slot);

-- Slot zero is reserved for openid. An assigned slot and scope stay paired for the app's lifetime.
CREATE TRIGGER oidc_client_scopes_validate_slot
BEFORE INSERT ON oidc_client_scopes
WHEN (NEW.scope_slot = 0) <> (NEW.scope_id = 0)
  OR EXISTS (
    SELECT 1 FROM oidc_client_scopes cs
    WHERE cs.tenant_id = NEW.tenant_id AND cs.client_uuid = NEW.client_uuid
      AND ((cs.scope_slot = NEW.scope_slot AND cs.scope_id <> NEW.scope_id)
        OR (cs.scope_id = NEW.scope_id AND cs.scope_slot <> NEW.scope_slot))
  )
BEGIN
  SELECT RAISE(ABORT, 'Invalid or reassigned OIDC scope slot');
END;

CREATE TRIGGER oidc_client_scopes_keep_slot
BEFORE UPDATE ON oidc_client_scopes
WHEN NEW.tenant_id <> OLD.tenant_id OR NEW.client_uuid <> OLD.client_uuid
  OR NEW.scope_id <> OLD.scope_id OR NEW.scope_slot <> OLD.scope_slot
BEGIN
  SELECT RAISE(ABORT, 'OIDC scope slot assignments are immutable');
END;

CREATE TRIGGER oidc_client_scopes_keep_assignment
BEFORE DELETE ON oidc_client_scopes
WHEN EXISTS (
  SELECT 1 FROM oidc_clients c WHERE c.tenant_id = OLD.tenant_id AND c.client_uuid = OLD.client_uuid
)
BEGIN
  SELECT RAISE(ABORT, 'Disable the OIDC scope instead of deleting its assignment');
END;

-- Direct inserts that omit a UUID receive the default mapping. The admin API supplies its own
-- UUID and inserts its chosen mapping in the same transaction as the client.
DROP TRIGGER oidc_clients_initialize_scope_policy;
CREATE TRIGGER oidc_clients_initialize_scope_policy
AFTER INSERT ON oidc_clients
WHEN NEW.client_uuid = ''
BEGIN
  UPDATE oidc_clients
  SET client_uuid = lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) ||
      '-4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
      substr('89ab', (random() & 3) + 1, 1) || substr(lower(hex(randomblob(2))), 2) ||
      '-' || lower(hex(randomblob(6)))
  WHERE tenant_id = NEW.tenant_id AND client_id = NEW.client_id;

  INSERT INTO oidc_client_scopes (tenant_id, client_uuid, scope_id, scope_slot)
  SELECT c.tenant_id, c.client_uuid, s.scope_id, s.scope_id FROM oidc_clients c CROSS JOIN oidc_scopes s
  WHERE c.tenant_id = NEW.tenant_id AND c.client_id = NEW.client_id AND s.scope_id IN (0, 1, 2);
END;
