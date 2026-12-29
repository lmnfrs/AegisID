# Proposal

## Why

The audit log always shows "Unavailable" for IP address and user agent, because the server does not record them. Without them, an admin cannot tell where a suspicious change came from. Separately, registering an app needs only an admin session, while editing one also needs step-up.

## What Changes

- Every new audit event stores the IP address and user agent of the request that caused it.
- Admins see both in the event details and the CSV export. Users do not see them in their own activity log.
- A daily job clears both values from events older than 90 days. The events stay.
- `POST /admin/services` needs step-up and `authRateLimit`, like editing an app.

In scope: `BR-16`, `BR-17`, `US-A04` (`AC-A04.1`), `US-A05` (`AC-A05.1`, `AC-A05.2`).

Out of scope: searching or filtering by IP address, recording failed attempts, filling in old events, and a retention setting per tenant.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `audit-logging`: request details and their retention.
- `admin-management`: step-up for app registration.

## Impact

- **Worker:** every writer of `activity_events`, `src/worker/lib/activity-events.ts`, `src/worker/admin/services.ts`, and a new scheduled handler in `src/worker/index.ts`.
- **Database:** migration `0017_activity_request_details.sql` adds two nullable columns and an index. It must be applied before the Worker is deployed. Previews use the production database.
- **Config:** one scheduled trigger, on production only.
- **SPA:** audit log details and export, registration dialog.
- **Docs:** ADR 0013, API reference, traceability matrix.
- **Privacy:** IP addresses and user agents are personal data.
