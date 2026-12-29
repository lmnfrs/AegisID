# Proposal

## Why

`/authorize` accepts `scope` only as a hexadecimal bitmask whose bits depend on each app's slot assignments. OIDC client libraries send space-separated names such as `openid profile email`, so they receive `invalid_scope`, even though discovery advertises those names. The change is cheapest now, before relying parties are built around masks.

## What Changes

- **BREAKING** `/authorize` accepts `scope` as space-separated, case-sensitive names. Hexadecimal masks such as `15` are rejected with `invalid_scope`.
- **BREAKING** The `/token` response and the access token `scope` claim carry granted names, for example `openid email`.
- `/authorize` ignores scope names that AegisID does not support, as ADR 0008 already decided. A supported scope that is disabled for the app is still rejected.
- **BREAKING** The admin services API replaces `scopeIds` and `scopeSlots` with `scopes`, an array of names, in requests and responses.
- The admin UI stops offering `offline_access`, which the server does not support, and the app drawer shows the scopes the app really has.

In scope: `BR-19`, `US-U03` (`AC-U03.1`, `AC-U03.2`), `US-A04` (`AC-A04.1`, `AC-A04.2`).

Out of scope: `nonce`, refresh tokens and `offline_access`, a consent step, new scopes, choosing or editing an app's scopes in the admin UI, an update route for apps, and removing the `scope_slot` column. This change does not make the provider conformance-tested.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `oidc-sso`: scope format in authorization, token issuance and UserInfo; per-app slots stop being part of the contract.
- `admin-management`: app registration and listing use scope names.

## Impact

- **Worker:** `src/worker/oidc/{shared,authorize,token,userinfo}.ts`, `src/worker/admin/services.ts`.
- **SPA:** `src/web/lib/oidcScopes.ts`, `src/web/pages/admin/AdminServices.tsx`.
- **Docs:** `docs/api/v1/oidc/`, `docs/api/v1/admin/README.md`, `src/worker/README.md`, ADR 0008, `openspec/traceability-matrix.md`.
- **Relying parties:** any app sending a mask must switch to names when this is deployed. The local database has no registered apps; the deployed database has not been checked.
- **Users:** access tokens issued before deployment stop working at UserInfo, so affected users sign in to the app again. AegisID sessions are unaffected.
- No D1 migration, new route, binding or dependency.
