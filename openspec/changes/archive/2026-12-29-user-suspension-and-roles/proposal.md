# Proposal

## Why

Admins cannot disable an account or change a role: the buttons only say the action is unavailable. The server also ignores `users.status`, so a suspended user could still sign in, keep a session, recover the account and get tokens.

## What Changes

- Admins can suspend and reactivate users, one or up to 50 at a time, and grant or revoke the admin role.
- Suspending ends the user's sessions at once and stops unfinished sign-ins, recoveries and invitations.
- Suspended users are refused at sign-in, in sessions, in every recovery step, at code exchange and at UserInfo.
- Admins cannot change their own status or role, so a tenant always keeps an active admin.
- Each change is recorded in the audit log.
- The unused "reason" field is removed from the suspend dialog.

In scope: `BR-03`, `BR-07`, `BR-16`, `BR-17`, `US-U01` (`AC-U01.1`), `US-A01` (`AC-A01.2`, `AC-A01.3`), `US-A05` (`AC-A05.1`).

Out of scope: editing profile data, deleting users, bulk role changes, a stored reason, notices to the affected user, revoking tokens already held by apps, and logging failed sign-ins.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `authentication`: suspended users are blocked everywhere.
- `admin-management`: status and role changes.
- `audit-logging`: four new event kinds.

## Impact

- **Worker:** new `src/worker/admin/accounts.ts`; `src/worker/lib/{session,webauthn-db,activity-events}.ts`, `src/worker/login/index.ts`, `src/worker/oidc/{token,userinfo}.ts`, `src/worker/recover/index.ts`, `src/worker/admin/index.ts`.
- **SPA:** admin users screen, suspend dialog, user drawer, sign-in error, audit labels.
- **Docs:** ADR 0012, API reference, traceability matrix.
- No migration, binding, secret or dependency.
