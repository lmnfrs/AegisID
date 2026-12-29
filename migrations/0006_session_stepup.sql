-- Step-up window for adding a passkey: set after the user re-proves possession of an existing
-- passkey, cleared with the session. NULL or a past time means no step-up.
ALTER TABLE sessions ADD COLUMN stepup_until INTEGER;
