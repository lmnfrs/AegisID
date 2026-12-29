-- Request details on audit events, cleared after 90 days (ADR 0013). Only the rows that still have them are indexed.
ALTER TABLE activity_events ADD COLUMN ip_address TEXT;
ALTER TABLE activity_events ADD COLUMN user_agent TEXT;
CREATE INDEX activity_events_request_details ON activity_events (created_at)
  WHERE ip_address IS NOT NULL OR user_agent IS NOT NULL;
