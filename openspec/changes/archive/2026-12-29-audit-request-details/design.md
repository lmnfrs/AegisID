# Design

The decision record is [ADR 0013](../../../docs/adr/0013-audit-request-details.md).

## Recording

- One helper returns `{ ip, userAgent }` for a request. All event writers use it.
- The IP address comes only from `CF-Connecting-IP`. `X-Forwarded-For` is never read, because a client can set it. A missing value, or one longer than 45 characters or with characters outside `[0-9a-fA-F:.]`, is stored as `NULL`.
- The user agent has control characters removed and is cut to 512 characters. Empty becomes `NULL`. It is client-supplied text, so the SPA shows it as plain text and the CSV export escapes it like every other cell.
- Values are bound parameters in the existing `INSERT` statements. The conditions that guard those statements do not change.

## Reading

- `GET /admin/audit` returns `ipAddress` and `userAgent`, or `null`. `GET /dash/activity` returns neither.
- Search `q` does not match them.

## Retention

- The Worker's `scheduled` handler runs daily and sets both columns to `NULL` where `created_at` is more than 90 days ago.
- It is one idempotent statement, so a missed or repeated run does no harm. A partial index on rows that still hold a value keeps it cheap.
- The trigger is declared for production only. Previews share the same database, so a second trigger would only repeat the work.

## Step-up on registration

- Guards run in the same order as for `PATCH`: body limit, `authRateLimit`, `requireStepUp`. The dialog uses `useStepUpSubmit` and keeps its input.
