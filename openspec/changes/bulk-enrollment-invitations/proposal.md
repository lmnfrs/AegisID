# Proposal

## Why

An admin can tick several users on the User Management page, but "Approve & Send" only works when exactly one pending user is selected. Onboarding a group means repeating the same dialog for each person. ADR 0010 left the bulk action disabled at first, because one request per user would soon reach the limit of 10 requests per minute.

## What Changes

- "Approve & Send" works for 1 to 50 selected pending users. Each person gets their own email with their own link.
- One dialog lists every recipient. One checkbox confirms that the admin has verified the identity of all of them, and one passkey check covers the whole batch.
- A user who already has an unexpired link gets a new one, and the earlier link stops working, as with a single send today. The dialog says so.
- If some emails fail, the others are still sent. The page reports the result and keeps the failed users selected, so the admin can try again.
- Selected users who cannot be invited are left out and counted in the dialog.

In scope: `BR-02`, `BR-07`, `BR-12`, `BR-16`, `BR-17`, `US-A02` (new `AC-A02.3`).

Out of scope: creating users in bulk or importing them from a file, selecting all users across pages, background sending, automatic retries, and any change to the enrollment steps, the link lifetime or the single-user action in the drawer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-management`: admins can issue enrollment invitations to several users in one request.

## Impact

- **Worker:** `src/worker/admin/enrollment.ts`, and `src/worker/admin/accounts.ts` to share the user ID list check.
- **API:** new `POST /t/:slug/api/v1/admin/users/invitations`.
- **SPA:** `src/web/pages/admin/AdminUsers.tsx`, `src/web/lib/adminUsers.ts`, and a new bulk dialog.
- **Docs:** a note in ADR 0010, the admin API reference and the traceability matrix.
- No migration, binding, secret or dependency.
