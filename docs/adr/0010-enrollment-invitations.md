# 0010. Enrollment by admin invitation

- Status: Accepted
- Date: 2026-12-27

## Context

No production route creates a user. The enrollment wizard at `/t/:slug/enroll` is a prototype: it shows a seeded identity, registers a passkey in the browser only, and accepts a fixed TOTP code. The admin screens for creating a user and issuing a link do nothing.

An enrollment link gives whoever opens it a new account's first credential, so it must be short-lived, bound to one user, and useless once the account is set up. A user must also not end up half enrolled: `admin/users` treats a user with any passkey as active, and recovery (ADR 0006) needs a verified email and TOTP.

## Decision

An admin creates the user, then issues an emailed invitation. The invitee registers a passkey and confirms TOTP. Nothing is written to `credentials` or to the user's TOTP and email verification columns until both succeed. Then everything is committed in one D1 batch.

### Admin routes

Under the `admin` router, so `requireSession` and `requireAdmin` apply. Both also use `authRateLimit` and `requireStepUp`. Without step-up, a stolen admin cookie could create a second admin account and outlive the session.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/admin/users` | Create a user from `username`, `fullName`, `email` and `role`. The email is stored unverified. A duplicate username or email in the tenant returns `409`. |
| POST | `/admin/users/:id/invitation` | Issue or reissue the invitation and email the link. Returns `409` if the user is suspended or already has a passkey. |

- Reissuing replaces the previous invitation, so only the newest link works.
- An invitation cannot be issued to an enrolled user. It is not a way around recovery.
- If the mail fails, the route returns `502` and the admin can reissue. The UI reports a link as sent only on `200`.
- If `RP_ORIGIN` does not resolve to one origin, the route returns `503`, as `POST /dash/email` does.

### Public routes

In a new `src/worker/enroll/` router, mounted at `/t/:slug/api/v1/enroll`. The existing `runWorkerFirst` patterns cover it.

| Step | Route | Authorized by | Result |
| --- | --- | --- | --- |
| 1 | `POST /enroll/start` | Link token, Turnstile | Transaction token, its expiry, and the invited name and email |
| 2 | `POST /enroll/passkey/options` | Transaction token | Registration options |
| 3 | `POST /enroll/passkey/verify` | Transaction token | Stores the verified passkey as pending, returns a new TOTP secret |
| 4 | `POST /enroll/complete` | Transaction token, TOTP code | Commits the enrollment |

- **Link token.** `/t/<slug>/enroll#token=<token>`, 32 random bytes, stored only as a SHA-256 hash. It is in the fragment so it does not reach server logs. It expires 24 hours after issue.
- **Transaction token.** A separate random token, stored hashed, valid for 15 minutes or until the invitation expires, whichever is first. The SPA holds it in memory and sends it as a Bearer token. It is opaque, not a JWT, because every step reads the invitation row anyway.
- **Restarting.** `start` does not consume the link. It issues a new transaction token, invalidates the previous one and clears any pending passkey and TOTP secret. After a page reload the invitee opens the same link again. The link is spent when enrollment completes.
- **Passkey.** The challenge is single use and bound to the invited user. Options use the stored `user_handle` and require a resident key and user verification.
- **TOTP.** The secret is generated on the server and stored encrypted, with the same AAD as today. A wrong code can be retried until the transaction expires.
- **Completion.** One batch inserts the credential, sets the TOTP columns, sets `email_verified_at`, records the event and deletes the invitation. The insert requires a live transaction, an active user with no passkey, and the same TOTP secret that was checked. The other statements require that insert, so a replayed or raced request changes nothing.
- **After completion.** The server emails a notice and the SPA goes to the login page. No session is created, so the first sign-in proves that the passkey works.

A bad, expired, replaced or spent token always gets the same `401`. All responses are `no-store`.

All four routes use `authRateLimit`. Only `start` uses `requireTurnstile`, with action `enroll_start`. The later steps need a random token that is issued after that check. This narrows the rule in ADR 0007 for these routes.

### Data

A new migration adds `enrollment_invitations`, keyed by `(tenant_id, user_id)` so a user has at most one invitation:

- `token_hash`, `email`, `created_by`, `expires_at`
- `tx_hash`, `tx_expires_at`
- Pending passkey: `credential_id`, `public_key`, `counter`, `transports`, `nickname`
- Pending TOTP: `totp_secret_enc`

Completion sets `email_verified_at` only if the invitation's address still equals `users.email`. `activity_events` gains the kinds `user_created`, `user_invited` and `user_enrolled`, which appear in the tenant audit log.

## Alternatives

- **Save the passkey first, then set up TOTP in a normal session.** Reuses more code, but someone who stops halfway has an active account with no recovery factor.
- **Consume the link at `start`.** Stricter, but a reload or a closed tab would need a new invitation from an admin.
- **Reuse the recovery JWT and `recovery_grants`.** Enrollment needs a row for pending factors anyway, so a JWT adds a second source of truth.

## Consequences

- Anyone who can read the invitation email within its lifetime can enroll as that user. The completion notice goes to the same mailbox, so it does not help if the mailbox itself is compromised.
- Enrollment makes four or more rate-limited requests. At 10 per minute per tenant and IP, an office behind one address can enroll about two people per minute.
- Bulk invitations meet the same limit, so the bulk action stays disabled at first.
  - Note (2026-12-30): The bulk invitation route `POST /admin/users/invitations` now exists. It sends up to 50 invitations in one request. The enrollment steps are still limited, so an office behind one address can still enroll only about two people per minute.
- An invitee without an authenticator app cannot finish.
- The first admin of a tenant still has to be created outside these routes.
- `safeNext` in `src/web/lib/stepup.ts` accepts only `/dash/` pages and must also accept `/admin/` pages of the same tenant.
- This ADR does not claim AAL2 compliance.

## Resolved questions

1. **Link lifetime.** 24 hours. The prototype UI said 10 minutes, which is short for an email the invitee may not be expecting.
2. **Username.** The admin enters it. Using the email address was rejected: usernames are limited to 64 characters at login and would go stale when an email changes.
3. **Create and invite.** Two separate actions, as in the prototype, rather than sending the invitation when the user is created.

## Implementation order

1. Migration, admin create and invite routes, audit kinds.
2. Enrollment routes.
3. Enrollment wizard on the real routes. Remove the mock registration branch from `usePasskeyAuth`.
4. Admin create and invite UI, including the step-up return path.

Each step updates the API reference and passes `pnpm build` and `pnpm lint`. Steps 3 and 4 also need a browser check with a virtual authenticator.
