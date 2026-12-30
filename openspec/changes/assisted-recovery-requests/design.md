# Design

## Context

See proposal.md for the motivation. The parts this change builds on:

- `POST /admin/users/:id/recovery` in `src/worker/admin/recoveries.ts` already checks eligibility, requires step-up, emails the link and records `recovery_issued`.
- `POST /recover/request` in `src/worker/recover/index.ts` is the pattern for a public route with a neutral reply.
- `RecoveryEmailForm.tsx` only leads to the self-service link, which the Worker sends only to users with TOTP enrolled.
- ADR 0011 rejected a public request form for now, because of spam, account enumeration and the offline identity check. The decisions below answer the first two. The identity check stays with the admin.

## Goals / Non-Goals

**Goals:** give a locked-out user a way to ask; keep one path for issuing a link.

**Non-Goals:** proving who made the request, or a general ticket system.

## Decisions

**1. A separate table with one row per user.** Migration `0020` adds `recovery_requests` with `id`, `tenant_id`, `user_id` and `created_at`, unique on `(tenant_id, user_id)`, with a foreign key to `users` that cascades. A request has no link token or issuing admin, so it does not fit `assisted_recoveries`, where both are `NOT NULL`. One row per user also limits what a spammer can create.

**2. Closed requests are deleted.** The audit log keeps `recovery_issued` and `recovery_request_dismissed`, so a stored status would only repeat it. Expiry is computed from `created_at` when read. An expired row stays until it is replaced or the user recovers.

**3. One conditional upsert.** The route runs a single `INSERT ... SELECT` from `users` with the same eligibility rules as issuing. On conflict it replaces the ID and time only if the existing row has expired. Known and unknown addresses run the same statement and no email is sent, which keeps timing differences small. A database error is logged without the address and still returns the neutral reply, as in `/recover/request`.

**4. Issuing stays on the existing route.** The admin page opens `AssistedRecoveryDialog` for the requesting user. The Worker deletes the request only after the email was sent, so a mail failure leaves it in the list. If that delete fails, the error is logged and the call still succeeds; the admin can dismiss the leftover request. An "approve" route was rejected because it would duplicate the security checks.

**5. Dismiss by request ID.** The audit insert and the delete run in one batch under the same condition, as in recovery cancellation. Using the request ID instead of the user ID means an old page cannot dismiss a newer request.

**6. Completing a recovery removes the request.** The batch in `/recover/passkey/verify` gets one more delete with the existing `newExists` guard. It applies to both kinds of recovery.

**7. No audit event for the request itself.** `activity_events` needs an actor, and the requester is not authenticated. Naming the user as the actor could be false. The open list shows when the request was made.

**8. Admins are not notified.** Email to admins from a public route could be used to flood them. The user is told to contact an administrator, which the identity check needs anyway.

The new public path matches the existing `/t/*/api/*` entry in `runWorkerFirst`, and `/recover/*` already sets `no-store`. `cloudflare.config.ts` does not change, so preview and production stay in step. ADR 0015 records the reversal of the rejected alternative in ADR 0011.

## Risks / Trade-offs

- [Someone requests recovery for another person's account] → A request gives no access. The admin page says it does not prove identity, the issue dialog requires the identity confirmation, and the link goes only to the verified address.
- [An attacker follows a request with a convincing call to the admin] → This risk exists today, but a listed request can look more trustworthy. The warning reduces it and does not remove it.
- [Requests are made again after being dismissed] → Rate limit, Turnstile and one row per user limit the volume. Repeats are still possible.
- [Nobody looks at the list] → The page tells the user to contact an administrator as well. Requests expire after 7 days.
- [The only admin is locked out] → Another admin is still needed. This change does not solve that.
- [No test runner in the repo] → A script against a throwaway database covers the Worker scenarios.

## Migration Plan

1. Apply `0020` before deploying the Worker. Previews share the production database, so this also comes before testing on a preview.
2. Deploy the Worker and the SPA together.
3. To roll back, deploy the previous Worker. It ignores the new table.
