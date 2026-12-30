# 0011. Assisted recovery by an administrator

- Status: Accepted
- Date: 2026-12-29

## Context

Self-service recovery (ADR 0006) needs the verified email and a TOTP code. A user who lost both their passkeys and their authenticator app has no way back. ADR 0010 rules out invitations for enrolled users, so that an invitation is not a way around recovery.

The admin portal has a Recovery Request screen, but it is a prototype with invented data.

An assisted recovery replaces a user's credentials without any factor except the mailbox. The identity check happens outside the system. The design must limit what a mistaken or malicious admin, or someone holding a stolen admin session, can do with it.

## Decision

An admin starts the recovery after the organization has checked the person's identity offline. The server emails a link to the user's verified address. The link opens the existing recovery passkey step without TOTP.

### Routes

| Method | Path | Guards | Purpose |
| --- | --- | --- | --- |
| POST | `/admin/users/:id/recovery` | Admin session, `authRateLimit`, `requireStepUp` | Issue the recovery and email the link |
| GET | `/admin/recoveries` | Admin session | List recoveries and their status |
| POST | `/admin/recoveries/:id/cancel` | Admin session, `authRateLimit` | Cancel a recovery that has not finished |
| POST | `/recover/assisted` | `authRateLimit`, `requireTurnstile("recover_assisted")` | Exchange the link for the recovery token |

Paths are under `/t/:slug/api/v1`. Existing `runWorkerFirst` patterns cover them.

### Rules

- **Who can be recovered.** An active user in the same tenant with a verified email and at least one passkey. A user without a passkey gets an invitation. An admin cannot start their own recovery.
- **Link.** `/t/<slug>/recovery#assist=<token>`, 32 random bytes, stored only as a SHA-256 hash. It lasts 15 minutes and works once, like a self-service link. The API never returns it, so the admin cannot use it.
- **One at a time.** Issuing again cancels the user's earlier unfinished recovery and removes its grant.
- **Exchange.** One conditional update marks the link as opened, so two requests cannot both succeed. The result is the same 10-minute `aegisid-recovery` token and `recovery_grants` row that ADR 0006 uses. The row also names the assisted recovery. Every failure returns the same `400`.
- **Completion.** The batch in `/recover/passkey/verify` stores the new passkey and removes the old ones and all sessions. For an assisted recovery it also removes the TOTP secret, any pending TOTP setup and the user's other recovery grants. Self-service recovery keeps TOTP. Either kind of recovery cancels any other assisted recovery that is still open for that user.
- **Cancelling.** Works until the new passkey is stored, including after the link was opened. It needs no step-up, because it only removes access.
- **Mail failure.** The recovery is cancelled and the route returns `502`. An unresolved wildcard origin returns `503` before anything is stored.
- **Notices.** The user is emailed when the link is opened and when passkeys are replaced, as in self-service recovery.
- **Audit.** `recovery_issued` and `recovery_cancelled` name the admin and the user. Completion is recorded as `passkey_recovered`.

### Data

Migration `0015` adds `assisted_recoveries` and a nullable `recovery_grants.assisted_recovery_id`. Rows are kept as history. Status is derived from the timestamps: `completed`, `cancelled`, `opened`, `pending` or `expired`.

## Alternatives

- **A public request form with an approval queue.** Rejected for now. It adds a public endpoint that needs spam limits and must not reveal accounts, and the offline identity check happens anyway. Later adopted in [ADR 0015](0015-assisted-recovery-requests.md).
- **Show the link to the admin.** Helps users without a mailbox, but lets an admin take over any account.
- **Keep the old TOTP.** The user has lost the authenticator. If someone else has it, it would still count as a recovery factor.
- **Reuse `recovery_tokens`.** Its `kind` check does not allow a new value without rebuilding the table, and its rows are deleted on use, so there would be no history to list.

## Consequences

- Anyone who can read the user's mailbox during the 15 minutes can complete the recovery. Step-up, the audit trail and the notices reduce this risk but do not remove it.
- An admin who also controls a user's mailbox can take over that account. The audit log records who issued the recovery.
- The identity check is a confirmation in the UI. The server cannot verify that it happened.
- Until the user sets up TOTP again, self-service recovery is not available to them.
- A user who has also lost their mailbox still cannot recover. Changing a user's verified email as an admin needs its own decision.
- This ADR does not claim AAL2 compliance.
