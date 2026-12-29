-- Account lifecycle is stored here. Passkey enrollment is tracked by credentials.
ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'suspended'));
