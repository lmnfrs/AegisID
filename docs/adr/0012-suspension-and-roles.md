# 0012. Account suspension and role changes

- Status: Accepted
- Date: 2026-12-29

## Context

`users.status` and `users.role` exist, but no route changes them, and nothing checks for a suspended user. The admin screen shows both actions as unavailable. Suspension is only useful if it takes effect everywhere at once: sign-in, open sessions, recovery and OIDC.

## Decision

- **Routes**, under `/t/:slug/api/v1/admin`, with an admin session, `authRateLimit` and `requireStepUp`:
  - `POST /users/status` sets `active` or `suspended` for 1 to 50 users.
  - `POST /users/:id/role` sets `admin` or `user` for one user.
- **No self-service.** An admin cannot change their own status or role.
- **Always one admin.** Every write also requires the acting admin to still be an active admin at that moment. Because they cannot be their own target, the tenant always keeps at least one, even when two admins act on each other at the same time.
- **All or nothing.** If any user in a status request is unknown to the tenant, nothing changes. Users already in the requested state are left alone and get no audit event.
- **Suspending** sets the status and, in the same batch, deletes the user's sessions, authorization codes, recovery links and grants and enrollment invitation, and cancels open assisted recoveries. Passkeys, TOTP and history stay.
- **Enforcement** is on every read, not only by deleting rows. Sessions, sign-in, code exchange, UserInfo and all recovery steps require an active user. The session insert has the same condition, so a sign-in that races with a suspension creates no session.
- **Sign-in answer.** A suspended user gets `403` with code `ACCOUNT_DISABLED`, but only after a valid passkey assertion. Options and recovery requests answer as they do for anyone else, so they do not reveal the status.
- **Reactivating** restores access with the same passkeys and TOTP. Old links and sessions stay dead.
- **Role changes** apply on the user's next request, because the role is read from the database each time.
- **Audit.** `user_suspended`, `user_reactivated`, `admin_granted` and `admin_revoked` name the acting admin and the user.

## Alternatives

- **Count the remaining admins.** Needs a check that is correct under concurrency. Requiring the actor to stay an active admin gives the same guarantee with one condition.
- **Store a reason with each suspension.** Needs a new column in the audit table and free text that may hold personal data. Left out until someone needs it.
- **One request per user for bulk actions.** Runs into the limit of 10 requests per minute.

## Consequences

- Tokens already issued to apps cannot be revoked. An ID token stays valid for up to 60 minutes, and an app's own session lasts as long as the app decides. UserInfo refuses the access token at once.
- The only admin of a tenant cannot step down or be suspended. They must promote someone else, who can then demote them.
- This ADR does not claim AAL2 compliance.
