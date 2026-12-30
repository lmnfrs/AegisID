# Worker (src/worker)

One Hono app is the Worker entry (`entrypoint` in `cloudflare.config.ts` points at `src/worker/index.ts`). It shares one origin with the SPA. Tenancy is by path: tenant routes hang off `new Hono().basePath("/t/:slug")`.

Production passkey sign-in sets a cookie session, both per tenant (`/t/:slug/api/v1/login`) and tenant-neutral (`/api/v1/login`, [Login and session](#login-and-session)). The [OIDC endpoints](#oidc-endpoints) provide an authorization code flow with PKCE, discovery, and JWKS. The dev passkey routes are dev-only tests. Dev `login/verify` returns an access token (see [Access tokens](#access-tokens)). Only `userinfo` checks an OIDC access token.

## Which requests reach the Worker

Only paths in `assets.runWorkerFirst` (`cloudflare.config.ts`) reach the Worker:

- `/t/*/api/*`
- `/t/*/.well-known/*`
- `/healthz`
- `/api/v1/login/*` (tenant-neutral sign-in)
- `/api/v1/dev/*`

Everything else goes to static assets. Because `notFoundHandling` is `"single-page-application"`, an unknown path returns `index.html` with status 200.

A new route outside these prefixes fails quietly: clients get HTML. Add its prefix to `runWorkerFirst` in the same change. OIDC endpoints live under `/t/{slug}/api/v1/oidc` and are covered by `/t/*/api/*` ([ADR 0003](../../docs/adr/0003-oidc-endpoint-paths.md)).

## Route layout

- Root app (`index.ts`): `/healthz`, the tenant-neutral sign-in `/api/v1/login/{options,verify}` (`login/neutral.ts`, always on), and in dev builds only, `/api/v1/dev/tenants` and `/api/v1/dev/token` (issue and verify an access token, `src/worker/dev/token.ts`).
- Tenant sub-app (`t`): health, enrollment, recovery, login, dashboard, admin, OIDC, and discovery routes. The [API index](../../docs/README.md#api-reference) lists their full paths and dev-only routes.
- Dev routes mount only when `showDev` is true: `import.meta.env.DEV`, or `VITE_SHOW_DEV=true` at build time. Dev routes have no authentication. Never set `VITE_SHOW_DEV=true` for a production build.

To add a tenant route, export a Hono instance from a module and mount it:

```ts
// src/worker/tenant-thing.ts
import { Hono } from "hono";
export const thing = new Hono<{ Bindings: Env }>();
thing.get("/", (c) => c.json({ tenant: c.req.param("slug") }));

// src/worker/index.ts
import { thing } from "./tenant-thing";
t.route("/api/v1/thing", thing);
```

`c.req.param("slug")` works inside mounted sub-apps, and the dev modules already rely on it. The router does not check the slug or that the tenant exists. Do that yourself (see Database).

## Bindings and config

- `Env` is a global interface generated into `.cloudflare/types/index.d.ts`. Run `pnpm cf-typegen` after you change a binding or var. Do not edit that file by hand.
- `DB` is D1. `EMAIL` is `bindings.sendEmail` with `dev: { remote: true }`, so the dev email test sends real mail, even locally.
- Vars: `RP_NAME`, `RP_ID`, `RP_ORIGIN`.
- The `ctx.isPreview` branch of `cloudflare.config.ts` does not inherit anything from the production branch. Repeat each var and binding there. Previews use the production D1 database, so they read and write live data. Apply a new migration there before a branch that needs it is pushed.
- `.dev.vars` (gitignored) overrides `vars` locally. Start from `.dev.vars.example`.
- `RP_ID` is effectively permanent. See [ADR 0001](../../docs/adr/0001-rp-id.md).

## Database

- Use `c.env.DB`. Write SQL only with `prepare(...).bind(...)`. Never interpolate values into SQL.
- The schema is `migrations/0001_init.sql`. `tenants`, `users` and `webauthn_challenges` use UUID keys; `credentials` is keyed by `(tenant_id, credential ID)` ([ADR 0002](../../docs/adr/0002-tenancy-and-keys.md)).
- Resolve the slug to `tenant_id` first and return 404 if it is unknown. Then scope every query by `tenant_id`.
- Make IDs with `crypto.randomUUID()`. WebAuthn user handles are random bytes from `crypto.getRandomValues`.
- Idempotent create: `INSERT ... ON CONFLICT DO NOTHING`, then either check `meta.changes` (409 in `dev/tenants.ts`) or `SELECT` again (`getOrCreateUser` in `dev/webauthn.ts`).
- Single-use rows: `DELETE ... RETURNING` (see `takeChallenge`).
- Never edit an applied migration. Add a new numbered file, such as `migrations/0002_*.sql`.
- Apply locally with `pnpm exec cf d1 migrations apply 6b492111-7b13-44a4-b4fa-7ee471ae7686 --local`. The repo has no remote migration step. Deploy steps are still a TODO in `README.md`.
- `migrations/0017_activity_request_details.sql` (IP address and user agent on `activity_events`) and `migrations/0018_tenant_contact.sql` (contact columns on `tenants`) must be applied before a Worker that uses them is deployed. Previews use the production database.
- `migrations/0019_login_challenges.sql` adds the `login_challenges` table (no `tenant_id`, for tenant-neutral sign-in) and the index `credentials_by_id` on `credentials (id)`, which the neutral lookup uses. It must be applied before the Worker is deployed. Previews use the production database.

## Responses and errors

Failures use `{ ok: false, error: "..." }`:

- 400: input validation. Validate before any D1 call. Slugs match `/^[a-z0-9-]{1,63}$/`.
- 404: `Unknown tenant`.
- 409: conflict, such as `Slug already exists`.
- 500: a caught exception.

Success bodies differ by route (`{ ok: true, ... }`, `{ tenants: [...] }`, `{ challengeId, options }`).

Dev routes put the exception message in 500 bodies so the dev pages can show it. Production routes should not do that.

## Access tokens

`lib/jwt.ts` signs and verifies ES256 JWTs with Web Crypto. Design and trade-offs: [ADR 0004](../../docs/adr/0004-access-token-signing.md).

- Needs secret `JWT_PRIVATE_JWK` (generate with `node scripts/gen-jwt-key.mjs`). A missing or bad key makes sign and verify throw, so routes return 500.
- `signAccessToken(env, { issuer, audience, userId, username })` returns `{ token, expiresAt }`. TTL is 60 minutes. It adds `preferred_username` when a username is provided. OIDC tokens include it with `profile` scope.
- `verifyAccessToken(env, token, { issuer, audience })` returns `{ ok: true, claims }` or `{ ok: false, error }`. It does not throw on a bad token.
- `iss` is `<request origin>/t/{slug}`. `aud` is passed in by the caller. The dev routes use `DASHBOARD_AUDIENCE` (`aegisid-dashboard`), recovery uses `RECOVERY_AUDIENCE` and OIDC uses `OIDC_ACCESS_AUDIENCE`.
- `requireToken` (`lib/auth.ts`) guards the two recovery passkey routes (`recover/passkey/options` and `recover/passkey/verify`), which accept only `RECOVERY_AUDIENCE` with scope `register_passkey`. No production route accepts an `aegisid-dashboard` token (see [ADR 0008](../../docs/adr/0008-pkce-and-sessions.md)).
- Dev callers: `POST /t/:slug/api/v1/dev/auth/login/verify` (returns `token` and `expiresAt` after a passkey check), `POST /api/v1/dev/token` (`{ slug, userId }`, no passkey check) and `POST /api/v1/dev/token/verify` (`{ slug, token }`). Dev page: `/dev/token`.
- Tokens cannot be revoked before `exp`.

## Login and session

`login/index.ts` (production, not dev-gated) mounts at `/t/:slug/api/v1/login`. `lib/session.ts` holds the cookie session. Design: [ADR 0008](../../docs/adr/0008-pkce-and-sessions.md).

- `POST /options`: body `{ username? }` (1-64 characters after trimming, optional). Runs `authRateLimit`, but not Turnstile. Returns `{ challengeId, options }`. An unknown username gets a discoverable-credential challenge.
- `POST /verify`: body `{ challengeId, response }`. Runs `authRateLimit`, but not Turnstile. On success it creates a session and sets the cookie. Returns `{ ok: true, username }`. It returns no token.
- `POST /logout`: deletes the session row and clears the cookie. Returns `{ ok: true }`. No rate limit or Turnstile.
- Errors: `400` for bad input, `Unknown, expired or already used challenge`, `Unknown credential`, `Credential does not belong to this username`, `User handle does not match credential` and `Authentication not verified`. `403` with code `ACCOUNT_DISABLED` for a suspended user with a valid assertion. `404` for an unknown tenant. `429` from `authRateLimit`. `500` with `Sign-in failed`. Production routes do not return exception text.
- Cookie: `__Secure-aegis_session` on https, `aegis_session` on http. HttpOnly, `SameSite=Lax`, `Path=/t/<slug>`, `Secure` on https, `Max-Age` 8 hours. `__Host-` is not used because it forces `Path=/`. Sign-in and logout also clear the old origin-wide cookies (`__Host-aegis_session` on https, `aegis_session` on http, at `Path=/`).
- `sessions` stores only `SHA-256(cookie value)` in `id_hash`. `getSession(c, tenantId)` accepts a row only for that tenant, only before `expires_at`, and only when the user's `users.status` is `active`. A suspended user gets `401`. The TTL is absolute: there is no sliding renewal.
- The cookie is scoped per tenant, so one browser keeps one session per tenant. A sign-in to one tenant does not replace another tenant's cookie.
- See the [login API](../../docs/api/v1/login/README.md).
- Tenant-neutral sign-in (`login/neutral.ts`, ADR 0014) mounts `POST /options` and `POST /verify` at `/api/v1/login` on the root app. It has no slug and no session check, and no Turnstile check. `options` reads no input and returns `{ challengeId, options }` with an empty `allowCredentials`. `verify` takes `{ challengeId, response }` and finds the account with `findCredentialByHandle` (`lib/webauthn-db.ts`). That lookup matches the credential ID **and** the user handle, across tenants, and returns a row only when exactly one matches. The tenant then comes from that row. `verify` returns `{ ok: true, slug, username }` and sets that tenant's cookie.
- Both neutral routes run `authRateLimit`, keyed by client IP only, and set `Cache-Control: no-store`. Every refusal is `400 Sign-in failed`, the same for a malformed or oversized body (over 16 KiB) as for a bad signature. The one exception is `403 ACCOUNT_DISABLED`, which is returned only after a valid assertion.
- `login/shared.ts` holds the checks that the tenant route and the neutral route share: the user handle comparison, `verifyAuthenticationResponse`, the suspension check, the counter update and `createSession`. Each route finds its challenge and account its own way and turns the outcome into its own answer.
- Neutral challenges are in `login_challenges`, through `saveLoginChallenge` and `takeLoginChallenge` in `lib/webauthn-db.ts`. They have no tenant, so a tenant challenge cannot be used on the neutral route, or the reverse.
- `createSession(c, tenantId, slug, userId, credentialId, attachment)` takes the slug as an argument. The cookie path comes from that slug, so the tenant route passes the URL slug and the neutral route passes the slug from the database row.

## Signed-in routes (dash)

`dash/index.ts` mounts at `/t/:slug/api/v1/dash` and is always on. Every route in the group is behind `requireSession` (`lib/session.ts`), which runs first through `dash.use("*", requireSession)`.

- `requireSession` returns `400` for a bad slug, `415` for a non-GET request without `Content-Type: application/json`, and `401` for an unknown tenant, no cookie, an unknown or expired session, or another tenant's session. Its errors use `Cache-Control: no-store`. On success it sets `c.var.session` to `{ tenantId, userId, username, role }`.
- `contact.ts` adds `GET /contact`, the tenant's Contact Us details. Any signed-in user can read them, and it needs no step-up. See the [dashboard API](../../docs/api/v1/dash/README.md#get-tslugapiv1dashcontact).
- See the [dashboard API](../../docs/api/v1/dash/README.md) for profile, passkey management, step-up, TOTP, and email routes.
- Add a new signed-in route to the `dash` router, not to a new Hono app, so the guard applies.

## Admin routes

`admin/index.ts` mounts at `/t/:slug/api/v1/admin` and is always on. `admin.use("*", requireSession, requireAdmin)` runs both guards before routing.

- `requireAdmin` (`lib/session.ts`) returns `403 {"ok": false, "error": "Forbidden"}` when `c.var.session.role` is not `admin`. Its errors use `Cache-Control: no-store`.
- The role is `users.role` (`user` or `admin`). `getSession` reads it on every request, so a change applies to the next request.
- `GET /ping` checks admin access and `GET /users` lists tenant users with filtering and pagination. Mount new admin routes on this router so both guards apply. See the [admin API](../../docs/api/v1/admin/README.md).
- `enrollment.ts` (enrollment invitations, [ADR 0010](../../docs/adr/0010-enrollment-invitations.md)) adds `POST /users` to create a user with no passkey, `POST /users/:id/invitation` to email one enrollment link, and `POST /users/invitations` to email links to 1 to 50 users in one request. All three need step-up. See the [admin API](../../docs/api/v1/admin/README.md#post-tslugapiv1adminusersinvitations).
- `recoveries.ts` (assisted recovery, [ADR 0011](../../docs/adr/0011-assisted-recovery.md)) adds `POST /users/:id/recovery` (step-up), `GET /recoveries` and `POST /recoveries/:id/cancel`. The link token is only emailed. The user exchanges it at `POST /recover/assisted` in `recover/index.ts`. See the [admin API](../../docs/api/v1/admin/README.md#post-tslugapiv1adminusersidrecovery) and the [recovery API](../../docs/api/v1/recover/README.md#post-tslugapiv1recoverassisted). It also covers assisted recovery requests ([ADR 0015](../../docs/adr/0015-assisted-recovery-requests.md)): `GET /recovery-requests` lists open requests, and `POST /recovery-requests/:id/dismiss` closes one and records `recovery_request_dismissed` in the same batch. Issuing a link deletes the user's request after the email is sent; if that delete fails, the error is logged and the call still succeeds. The request is stored by `POST /recover/assisted/request` in `recover/index.ts`. See the [admin API](../../docs/api/v1/admin/README.md#get-tslugapiv1adminrecovery-requests) for the list and dismiss routes.
- `accounts.ts` (suspension and roles, [ADR 0012](../../docs/adr/0012-suspension-and-roles.md)): `POST /users/status` suspends or reactivates 1 to 50 users, and `POST /users/:id/role` grants or revokes admin. Both need step-up, refuse the acting admin as target and write only while the acting admin is still an active admin. Suspending deletes the users' sessions, codes, recovery links, grants and invitations, and cancels open assisted recoveries, in one batch. See the [admin API](../../docs/api/v1/admin/README.md#post-tslugapiv1adminusersstatus).
- `services.ts` (OIDC apps, [ADR 0008](../../docs/adr/0008-pkce-and-sessions.md#update-2026-12-29-app-status-and-editing)): `GET /services` filters by `status` and by `scope` (`openid`, `profile` or `email`, returning apps with that scope enabled). `POST /services` registers an app and needs step-up, after `bodyLimit` and `authRateLimit`, like the edit route. `PATCH /services/:clientUuid` needs step-up and changes any subset of name, redirect URI, scopes and status in one batch. The batch checks the app's stored values, so a concurrent change returns `409`. Disabling an app or changing its redirect URI also deletes its unused authorization codes. See the [admin API](../../docs/api/v1/admin/README.md#patch-tslugapiv1adminservicesclientuuid). `POST /services/status` sets 1 to 50 apps to `active` or `disabled` in one batch. It needs step-up, after `bodyLimit` and `authRateLimit`, and returns `404` with no change if any ID is not an app of the tenant. Disabling deletes the unused authorization codes of the apps it disables, as the edit route does. See the [admin API](../../docs/api/v1/admin/README.md#post-tslugapiv1adminservicesstatus).
- `contact.ts` (Contact Us details) adds `PUT /contact`, which replaces the tenant's email, phone, link and note. It runs `bodyLimit` (8 KiB), `authRateLimit` and `requireStepUp`, and writes `tenant_contact_updated` in the same batch as the change, only when a value changes. See the [admin API](../../docs/api/v1/admin/README.md#put-tslugapiv1admincontact).

## Request details and the daily job

Design: [ADR 0013](../../docs/adr/0013-audit-request-details.md).

- `lib/request-details.ts` exports `requestDetails(c)`, which returns `{ ip, userAgent }` for the request. The IP address comes only from `CF-Connecting-IP`. Every `INSERT INTO activity_events` must bind these two values, so search the code for `INTO activity_events` when you add an event. Never read `X-Forwarded-For`.
- `index.ts` default-exports `{ fetch, scheduled }`, not the bare Hono app. The `scheduled` handler calls `clearOldRequestDetails` in `scheduled.ts`, which sets `ip_address` and `user_agent` to `NULL` for events older than 90 days. It deletes no events and runs as one statement, so a repeated run does no harm.
- The cron trigger is in `cloudflare.config.ts` (`17 3 * * *`) and exists only in the production branch. Previews share the production database, so they must not have a second trigger.

## OIDC endpoints

`oidc/` mounts at `/t/:slug/api/v1/oidc`. Authorize, token, userinfo and JWKS endpoints are available there. Public discovery is served at `/t/:slug/.well-known/openid-configuration`. Design: [ADR 0008](../../docs/adr/0008-pkce-and-sessions.md).

- `GET /authorize`: query `client_id`, `redirect_uri`, `response_type=code`, `scope` (space-separated names with `openid`, at most 512 characters; unsupported names are ignored; masks are no longer accepted), `state` (optional), `code_challenge` (43 characters, base64url) and `code_challenge_method=S256`. Each supported parameter may appear once. Nonce is unsupported and ignored like any unrecognized query parameter; clients should omit it. The stored scope is the granted names, in the order `openid`, `profile`, `email`.
  - No session: `302` to `/t/{slug}/login?return=<path and query>`.
  - Unknown or mismatched `client_id` or `redirect_uri`: `400` as plain text `Invalid client or redirect_uri`. The Worker does not redirect in this case.
  - Other errors: `302` to the client's `redirect_uri` with `error`, `error_description`, `state` and `iss`. Codes: `unsupported_response_type`, `invalid_scope`, `invalid_request`.
  - Success: `302` to `redirect_uri` with `code`, `state` and `iss`. The code is stored as a hash with a 60-second TTL. Response has `Cache-Control: no-store`.
  - `404 {"error": "Unknown tenant"}` for an unknown tenant. `500` plain text `Server error`.
- `POST /token`: `application/x-www-form-urlencoded` body with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id` and `code_verifier` (43-128 characters). Runs `authRateLimit`. Response has `Cache-Control: no-store`.
  - `200`: `{ access_token, token_type: "Bearer", expires_in: 3600, id_token, scope }`. `scope` is the granted names from authorize, space-separated. The `id_token` has `aud` set to `client_id` and omits nonce. The `access_token` has `aud` set to `aegisid-oidc-access`, and carries `scope` and `client_id`.
  - `400 {"error": ...}`: `invalid_request`, `unsupported_grant_type` or `invalid_grant`. `invalid_grant` covers an unknown, expired, reused or mismatched code, and a failed PKCE check. The code row is deleted before the checks run.
  - `429` from `authRateLimit`. `500 {"error": "server_error"}`.
- `GET|POST /userinfo` (`oidc/userinfo.ts`): `Authorization: Bearer` with the access token. Not rate limited. `200` returns `sub`, plus `preferred_username` for `profile`, and `email` and `email_verified` for `email`. Errors: `400` for a bad slug, `401` with `invalid_request` (no header) or `invalid_token`, `403` `insufficient_scope` when the token lacks `openid`, and `500 {"error": "server_error"}`. Responses are `Cache-Control: no-store`.
- `GET /jwks`: public JSON Web Key Set for verifying ES256 token signatures.
- `GET /t/:slug/.well-known/openid-configuration`: public discovery metadata using the configured tenant issuer. Advertises authorize, token, userinfo and JWKS URLs; authorization code flow, `code` response type, `query` response mode, public subjects, ES256, `none` token endpoint authentication, S256 PKCE and `openid`, `profile` and `email` scopes. Successful responses use `Cache-Control: public, max-age=300`.
- Authorization redirects to the registered client include `iss` set to the tenant issuer.
- Responses use OIDC's own shapes (`{ error }` and redirect errors), not `{ ok, error }`.
- Clients are rows in `oidc_clients`, with a `status` of `active` or `disabled` (migration `0016`). Admins register and edit them through the [admin API](../../docs/api/v1/admin/README.md#oidc-apps). `findOidcClient` (`oidc/shared.ts`) returns only active clients, so a disabled client is refused like an unknown one. Manual SQL is in [ADR 0008](../../docs/adr/0008-pkce-and-sessions.md#registering-a-client).
- Authorization, token exchange and userinfo enforce the client's enabled names in `oidc_client_scopes`. The catalog names are `openid`, `profile`, and `email`. `scope_slot` is stored but never read. See [Admin API](../../docs/api/v1/admin/README.md#oidc-apps) for registration defaults.
- Not built: end-session. No CORS on `/token`.

## WebAuthn

Library: `@simplewebauthn/server` v14, used by the login (`login/index.ts`, `login/neutral.ts`, `login/shared.ts`), enrollment, dashboard, and recovery routes, and by `dev/webauthn.ts`.

- Challenges are rows in `webauthn_challenges`. Tenant-neutral challenges are rows in `login_challenges` (see [Login and session](#login-and-session)). They expire after 5 minutes. Expired rows are pruned when a new one is saved.
- `lib/passkey-label.ts` exports `passkeyLabel(username, tenantName)`, which returns `<username> (<tenant name>)`. Registration options use it for both `userName` and `userDisplayName` in enrollment, dashboard passkey add, and recovery. Dev routes are unchanged. The label is only for the browser's passkey list. Nothing reads it back (ADR 0014).
- A challenge is deleted before it is checked. It is single use even if verification fails. The lookup then checks expiry, tenant and kind. A request with the wrong tenant or kind still uses up the challenge.
- Registration and login both set user verification to required.
- Login verify checks that the presented `userHandle` matches the credential's user. It also checks that the challenge's bound user, if any, matches.
- An unknown username gets a discoverable-credential challenge (empty `allowCredentials`) that is not bound to any user.
- Tenant-neutral verify matches the credential ID and the user handle together. It never looks up a credential by ID alone.
- `expectedOrigin()` handles previews. `RP_ORIGIN = "https://*.aegis.lmnfrs.org"` resolves to the request origin only when the host is one DNS label deep. Any other host returns the pattern, so verification fails closed.

## Type-checking

- `pnpm build` runs `tsc -b`, then `vite build`. This is the only type check.
- `tsconfig.worker.json`: lib ES2023, no DOM, `types: ["vite/client"]` for `import.meta.env`. It includes `.cloudflare/types/index.d.ts`, so runtime types such as `D1Database` come from there.
- `verbatimModuleSyntax` and `erasableSyntaxOnly` are on. Use `import type` for types. No enums, namespaces or parameter properties.
- `noUnusedLocals` and `noUnusedParameters` are on.

## Gotchas

- A route missing from `runWorkerFirst` returns the SPA's HTML with status 200.
- The tenant-neutral lookup (`findCredentialByHandle`) must keep matching on both the credential ID and the user handle. A credential ID alone is not unique across tenants.
- `/api/v1/dev/*` always reaches the Worker. In production its routes are not mounted, so requests get a 404.
- `/t/:slug/api/v1/health` does not check that the tenant exists. Do not copy it.
- Previews need every var and binding repeated in the `ctx.isPreview` branch.
- Changing `RP_ID` after users register passkeys makes those passkeys unusable.
- Auth, OIDC, crypto, database access and migrations need maintainer review ([AGENTS.md](../../AGENTS.md)).
