# 0013. IP address and user agent in the audit log

- Status: Accepted
- Date: 2026-12-29

## Context

The audit log names who did what, but not from where. An IP address and user agent help an admin investigate a stolen session. Both are personal data, so keeping them without a limit is hard to justify.

## Decision

- Every new event in `activity_events` stores `ip_address` and `user_agent` of the request that caused it. Older events stay empty.
- The IP address comes only from `CF-Connecting-IP`, which Cloudflare sets. `X-Forwarded-For` is ignored, because a client can set it.
- The user agent is client-supplied. It is cut to 512 characters, stripped of control characters, and never trusted for a decision.
- Only tenant admins can read them, for their own tenant.
- A daily job clears both values once an event is 90 days old. The event itself is kept.
- The job is the Worker's `scheduled` handler. Its trigger exists on production only, because previews share the production database.

## Alternatives

- **Keep them forever.** Simplest, but personal data grows without limit.
- **Keep them for 30 days.** Less data, but incidents are often found later than that.
- **Store a hash or a shortened IP address.** Less sensitive, but an admin could no longer compare it with other logs.
- **Clear old values while handling requests.** Needs no trigger, but a quiet tenant would keep its data past the limit.

## Consequences

- The Worker now has a scheduled trigger. If it stops running, old values stay until the next successful run.
- Clearing starts only when production runs this version. Nothing is due before 90 days after the first recorded event.
- D1 Time Travel can still hold cleared values until its own retention period ends.
- Users may be behind a shared or changing IP address, so an address does not identify a person by itself.
