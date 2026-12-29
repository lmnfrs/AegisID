-- Per-tenant user role. Existing and new users default to 'user'; admins are promoted explicitly.
-- The role is read from this column on the server, never from the client.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'));
