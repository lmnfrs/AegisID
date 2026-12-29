# Proposal

## Why

Admins can register an app but not change it. Fixing a redirect URI, removing a scope or turning an app off needs SQL on the live database. The app drawer shows an edit form that is always disabled, with fields the server does not have.

## What Changes

- Admins can change an app's name, redirect URI, allowed scopes and status. Changes need a recent passkey check.
- A disabled app cannot start sign-in, exchange codes or read UserInfo.
- The app list shows and filters by status.
- Admins can choose the scopes when they register an app. The API already accepts them.
- Fields without server support stay visible but disabled, marked as unavailable: application URL, post-logout URIs, client type, scope filter and bulk status buttons. They are never sent to the server.

In scope: `BR-02`, `BR-06`, `BR-16`, `BR-17`, `BR-19`, `US-U03` (`AC-U03.1`), `US-A04` (`AC-A04.1`, `AC-A04.2`), `US-A05` (`AC-A05.1`).

Out of scope: changing a client ID, deleting apps, several redirect URIs, confidential clients, app-initiated logout, bulk changes, and step-up for registering an app.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `admin-management`: editing apps and listing their status.
- `oidc-sso`: disabled apps are refused.
- `audit-logging`: three new event kinds.

## Impact

- **Worker:** `src/worker/admin/services.ts`, `src/worker/oidc/shared.ts`, `src/worker/lib/activity-events.ts`.
- **Database:** migration `0016_oidc_client_status.sql` adds one column with a default. It must be applied before the Worker is deployed. Previews use the production database.
- **SPA:** services page, app drawer, registration dialog, audit labels.
- **Docs:** API reference, ADR 0008 update, traceability matrix.
- No new binding, secret or dependency. Existing apps stay active.
