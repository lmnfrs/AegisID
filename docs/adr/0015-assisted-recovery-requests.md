# 0015. Assisted recovery requests

- Status: Accepted
- Date: 2026-12-30

## Context

ADR 0011 lets an administrator start an assisted recovery, after the organization has checked the person's identity offline. Only an admin can start one. A user who has lost both their passkeys and their authenticator app cannot ask for one from inside AegisID.

The recovery page offers only the hint "Lost your TOTP? Contact your administrator", and that hint appears after the user opens an emailed link. A user without TOTP never receives that link. The Contact Us page needs a sign-in, so the user reaches a dead end.

ADR 0011 rejected a public request form with an approval queue. The reasons were spam, account enumeration, and an identity check that happens offline anyway. This ADR revises that rejected alternative. The design below answers the first two reasons. The third stays as it is: the identity check remains with the admin.

## Decision

A signed-out user can ask for an assisted recovery by entering an email address. The request goes on a list that administrators review. It gives the user no access, sends no email to anyone, and does not change the account. For each request, an admin either confirms the person's identity offline and issues the recovery through the existing flow from ADR 0011, or dismisses the request.

### Routes

Paths are under `/t/:slug/api/v1`.

| Method | Path | Guards | Purpose |
| --- | --- | --- | --- |
| POST | `/recover/assisted/request` | `authRateLimit`, `requireTurnstile("recover_assisted_request")` | Ask for an assisted recovery by email address |
| GET | `/admin/recovery-requests` | Admin session | List open requests, oldest first |
| POST | `/admin/recovery-requests/:id/dismiss` | Admin session, `authRateLimit` | Close one request without issuing a recovery |
| POST | `/admin/users/:id/recovery` | Admin session, `authRateLimit`, `requireStepUp` | Existing route from ADR 0011. It now also closes the user's request after the email was sent |

### Rules for the request route

- The body is `{ "email": "..." }`. A valid email address returns HTTP `200` `{ "ok": true }`, whether or not the address belongs to an account. Invalid input returns `400`. A failed bot check returns `403`. An exceeded rate limit returns `429`.
- The reply is the same for known and unknown addresses. The route sends no email and records no audit event, because the requester is not signed in.
- A request is stored only for an address that passes the ADR 0011 eligibility rules: an active user in the same tenant, with a verified email address and at least one passkey. For any other address nothing is stored.
- Known and unknown addresses run the same database statement, which keeps timing differences small. If the database write fails, the error is logged without the address, and the route still returns the same `200` reply.
- The reply tells the user to contact an administrator, so that the administrator can check their identity.

### Rules for the list and dismiss routes

- `GET /admin/recovery-requests` lists only open requests made in the last 7 days, from users who can still be recovered under the ADR 0011 rules. Requests are listed oldest first. `page` is a positive whole number (default 1) and `pageSize` is a whole number from 1 to 100 (default 10). Invalid values return `400`.
- The admin screen states that a request does not prove identity.
- `POST /admin/recovery-requests/:id/dismiss` closes one open request in the admin's tenant. It does not change the user's account or any recovery already issued. It needs no step-up, because it changes no access.
- An unknown, expired, already closed, or foreign request returns `404` with the message "Unknown request", and records nothing.
- Dismissing a request records `recovery_request_dismissed` in the audit log, naming the acting admin and the user. The event is written in the same batch as the delete. If two admins dismiss the same request at the same time, exactly one succeeds.

### Rules for issuing from a request

- An admin issues the recovery through the existing `POST /admin/users/:id/recovery` route, with the same identity confirmation, step-up and eligibility rules as before.
- After the email with the link has been sent, the user's request is deleted. If sending fails with `502`, the request stays listed. If the delete fails after the email was sent, the error is logged, the call still succeeds, and the admin can dismiss the leftover request.
- An admin cannot issue a recovery for their own request. Another admin must act on it.
- Completing any recovery, either self-service or assisted, removes the user's request in the same batch that stores the new passkey.

### Rules for lifetime

- A user has at most one open request. A new request while one is open does not create another and does not extend it.
- A request expires 7 days after it was made. Expiry is computed from the creation time when the row is read. An expired row stays in the table until a new request replaces it or the user completes a recovery. Expired rows are never listed.
- The request route sends no email, and the user is not told whether an account was found.

### Data

Migration `0020_recovery_requests.sql` adds the `recovery_requests` table. It has one row per user, with the columns `id`, `tenant_id`, `user_id` and `created_at`. A unique constraint on `(tenant_id, user_id)` enforces one row per user. A foreign key to `users` cascades on delete.

Rows are deleted when a request is closed, whether by dismissal, by sending the link, or by completing a recovery. The table does not store a status. The audit log keeps `recovery_issued` and `recovery_request_dismissed`, which is the history. The migration must be applied before the Worker is deployed.

## Alternatives

- **Keep the status quo.** The Contact Us page needs a sign-in, so locked-out users have no way to ask from inside AegisID.
- **Email the administrators on each request.** Rejected for now. A public route could be used to flood administrators' inboxes. Administrators check the list instead.
- **Give the request an approve route that sends the link directly.** Rejected. It would copy the security checks of the existing issue route. The admin uses the existing issue dialog instead.
- **Record an audit event for each request.** Rejected. Activity events need an actor, and the requester is not authenticated. Naming the user as the actor would record a claim that nobody verified.
- **Store requests in `assisted_recoveries`.** Rejected. That table requires a link token and an issuing admin, and a request has neither.
- **Allow many requests per user.** Rejected. One row per user limits what one person can create.

## Consequences

- A public endpoint now writes to the database without a sign-in. Rate limits, Turnstile and one row per user keep the volume low. A user can still make a new request after a dismissal.
- A request does not prove identity. Anyone can ask for recovery for another person's address. The request gives them no access, because the link goes only to the verified address and the admin must still confirm identity and complete step-up. A request on the list can look more trustworthy than it is, so the admin's identity check matters more.
- The list depends on an administrator looking at it. Administrators are not notified by email, and requests expire after 7 days.
- If the only administrator is locked out, this change does not help. Another administrator is still needed.
- A user who has also lost their mailbox still cannot recover. The limits described in ADR 0011 still apply.
- The reply to every valid address is the same, so the public route does not reveal which accounts exist.
- This ADR does not claim AAL2 compliance.
