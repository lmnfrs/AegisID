# Proposal

## Why

Signing in needs the tenant's own link. The home page cannot offer sign-in, so it links to a fixed `demo` tenant that may not exist. Every passkey already belongs to exactly one account in one tenant, so the passkey itself can say where the user belongs.

## What Changes

- A new page, `/login`, signs a user in with a passkey without asking for a tenant or username, then opens that tenant's portal.
- The home page has one **Sign in** button to `/login`. Tenants remembered in this browser are listed below it. The five demo links are removed.
- New passkeys are labelled with the username and tenant name, such as `an (Acme)`, so the browser's passkey list can tell accounts apart.
- `/login` tells users without a passkey, in text, to use their organization's own link or contact their administrator.

In scope: `BR-02`, `BR-05`, `BR-07`, `BR-14`, `BR-16`, `BR-20`, `US-U02` (new `AC-U02.5`, `AC-U02.6`, `AC-U02.7`).

Out of scope: tenant-neutral recovery and enrollment, sign-in for OIDC apps (they keep the tenant's own page), relabelling existing passkeys, and a list of tenants from the server.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `authentication`: tenant-neutral sign-in and passkey labels.

## Impact

- **Worker:** new `/api/v1/login/{options,verify}`; shared verification code with the tenant sign-in; `createSession` takes the tenant slug.
- **Database:** migration `0019_login_challenges.sql` adds one table and one index. It must be applied before the Worker is deployed. Previews use the production database.
- **Config:** `/api/v1/login/*` in `runWorkerFirst`, for production and previews.
- **SPA:** new `/login`, home page.
- **Docs:** ADR 0014, API reference, traceability matrix.
- The tenant sign-in page and its API do not change.
