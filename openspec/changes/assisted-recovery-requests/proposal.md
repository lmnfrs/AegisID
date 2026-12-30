# Proposal

## Why

A user who lost both their passkeys and their authenticator app has no way to ask for an assisted recovery inside AegisID. Only an admin can start one. The recovery page offers an email link that is never sent to a user without TOTP, and the Contact Us page needs a sign-in, so the user reaches a dead end.

## What Changes

- The public recovery page gets a "Lost your authenticator app too?" option. It sends a request for assisted recovery to the organization's administrators.
- The reply is the same whether or not the email belongs to an account.
- Admins see open requests on the Assisted Recovery page. For each one they either check the person's identity and send the existing recovery link, or dismiss the request.
- A request gives no access. The admin still confirms the identity check and completes step-up before a link is sent.
- Dismissing a request is recorded in the audit log.
- A new ADR revises ADR 0011, which rejected a public request form for now.

In scope: `BR-01`, `BR-02`, `BR-04`, `BR-10`, `BR-14`, `BR-16`, `BR-17`, `US-U06` (new `AC-U06.3`), `US-A03` (new `AC-A03.3`), `US-A05` (`AC-A05.1`).

Out of scope: notifying admins by email, a menu badge, a message from the user to the admin, recovery for users who also lost their mailbox, public contact details, and any change to how the recovery link itself works.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-recovery`: users can request an assisted recovery without signing in.
- `admin-management`: admins can list, act on and dismiss those requests.
- `audit-logging`: one new event kind, `recovery_request_dismissed`.

## Impact

- **Worker:** `src/worker/recover/index.ts`, `src/worker/admin/recoveries.ts`, `src/worker/lib/activity-events.ts`.
- **API:** new `POST /recover/assisted/request`, `GET /admin/recovery-requests` and `POST /admin/recovery-requests/:id/dismiss`, all under `/t/:slug/api/v1`.
- **Database:** migration `0020_recovery_requests.sql`. It must be applied before the Worker is deployed.
- **SPA:** the public recovery page, the admin Assisted Recovery page and the audit log labels.
- **Docs:** a new ADR 0015, a note in ADR 0011, the API reference, `AGENTS.md` and the traceability matrix.
- No new binding, secret or dependency.
