# Proposal

## Why

The admin Services screen still shows controls that do nothing: a scope filter, bulk status buttons, an application URL, post-logout addresses and a client type selector. Before the production release, each one is either built or removed.

## What Changes

- Admins can filter apps by allowed scope.
- Admins can enable or disable up to 50 selected apps at once.
- The application URL and post-logout address fields are removed from both forms.
- The client type is shown as plain text: "Public client (PKCE S256)".

In scope: `BR-02`, `BR-06`, `BR-16`, `BR-17`, `BR-19`, `US-A04` (new `AC-A04.3`, `AC-A04.4`).

Out of scope: app-initiated logout, client secrets, an app launcher, and bulk changes to anything but status.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-management`: scope filter and bulk app status.

## Impact

- **Worker:** `src/worker/admin/services.ts`.
- **SPA:** services page, app drawer, registration dialog, one confirmation dialog.
- **Docs:** API reference, step-up route list, traceability matrix.
- No migration, binding, secret or dependency. The audit kinds already exist.
