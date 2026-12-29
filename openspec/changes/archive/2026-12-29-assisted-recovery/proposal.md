# Proposal

## Why

A user who lost both their passkeys and their authenticator app cannot get back into their account. The admin screen for this case is a prototype: it shows invented requests and tells admins that decisions were logged when nothing happened.

## What Changes

- An admin can start an assisted recovery for an enrolled user after an offline identity check. The server emails the user a 15-minute, single-use link.
- The link lets the user register a new passkey without a TOTP code. Finishing removes the old passkeys, sessions and TOTP.
- Admins can list recoveries with their status, and cancel unfinished ones.
- Issuing and cancelling are recorded in the audit log.
- The mock Recovery Request screen, its badge and its fixtures are replaced by real data.
- The recovery page no longer says that a request was sent to an admin.

In scope: `BR-01`, `BR-02`, `BR-09`, `BR-10`, `BR-11`, `BR-12`, `BR-16`, `US-U06` (`AC-U06.1`, `AC-U06.2`), `US-A03` (`AC-A03.1`, `AC-A03.2`), `US-A05` (`AC-A05.1`). The status of `US-A02` is corrected, because it shares a requirement with `US-A03` and is already built.

Out of scope: a public request form, recovery for users who also lost their mailbox, changing a user's email as an admin, blocking suspended users at sign-in, and bulk recovery.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-recovery`: assisted recovery becomes available, with its own completion rules.
- `admin-management`: issuing, listing and cancelling assisted recoveries.
- `audit-logging`: two new event kinds.

## Impact

- **Worker:** new `src/worker/admin/recoveries.ts`; changes to `src/worker/admin/index.ts`, `src/worker/recover/index.ts` and `src/worker/lib/activity-events.ts`.
- **Database:** migration `0015_assisted_recoveries.sql`. It must be applied before the Worker is deployed.
- **SPA:** admin users and recovery screens, the public recovery page, and removal of `src/web/context/mock/`.
- **Docs:** ADR 0011, API reference, `AGENTS.md`, traceability matrix.
- No new binding, secret or dependency. Self-service recovery does not change.
