# 0008. PKCE and browser sessions for the authorization code flow

- Status: Accepted
- Date: 2026-12-03

## Context

External client applications need a code flow to get a user's identity from AegisID. The authorization endpoint (ADR 0003) needs a signed-in user. The user signs in with a passkey in the SPA. The Worker must therefore remember that sign-in between the passkey check and the authorize request, and the browser must come back to the authorize request afterwards.

## Decision

Clients and the code flow:

- Public clients only. There is no client secret. `/token` does not read `client_secret`.
- PKCE with `S256` is mandatory. `plain` and a missing `code_challenge_method` are rejected with an `invalid_request` redirect error.
- Each client has one `redirect_uri`, stored in `oidc_clients`. Authorize and token compare it as an exact string.
- Authorization codes live 60 seconds. Only the SHA-256 of the code is stored, in `auth_codes`.
- A code is single use. `/token` removes the row with `DELETE ... RETURNING` once the request body is well-formed and before it checks expiry, client, `redirect_uri` and the PKCE verifier, so a code that fails those checks is also used up.
- `/token` takes a form body with `grant_type=authorization_code` and returns `access_token`, `id_token`, `token_type` (`Bearer`), `expires_in` (3600) and `scope`.
- `/authorize` ignores `nonce`, and `id_token` omits the claim. Clients should omit the query parameter.
- `id_token` has `aud` set to the `client_id`. `access_token` has `aud` set to `aegisid-oidc-access`. Both are ES256 JWTs from `src/worker/lib/jwt.ts` (ADR 0004).
- Scope filtering: `/authorize` stores only the requested scopes that are `openid`, `profile` or `email`. Unknown scopes are dropped and duplicates are removed. `/token` returns that granted set as `scope`. The `access_token` carries `scope` and `client_id`.
- `GET|POST /t/:slug/api/v1/oidc/userinfo` accepts only the `access_token` as a Bearer token (`aud` `aegisid-oidc-access`). It returns `sub`, `preferred_username` for `profile`, and `email` and `email_verified` for `email`. Responses are `Cache-Control: no-store`. The handler is `src/worker/oidc/userinfo.ts`.

Browser sessions:

- `POST /t/:slug/api/v1/login/verify` creates a session after a passkey check and sets an HttpOnly cookie. The body has no token: `{ "ok": true, "username": "..." }`.
- The cookie is `__Host-aegis_session` on https and `aegis_session` on http (local dev). It has `SameSite=Lax`, `Path=/`, and `Secure` on https. (Cookie name and path changed on 2026-12-05; see Update.)
- The cookie holds a random token. The `sessions` table stores only its SHA-256 (`id_hash`). A session expires 8 hours after creation. The TTL is absolute and does not slide.
- `POST /t/:slug/api/v1/login/logout` deletes the session row and clears the cookie.
- `login/options`, `login/verify` and `oidc/token` use `authRateLimit` (ADR 0005). No production login or OIDC route uses `requireTurnstile` (ADR 0007). It was removed from `login/options` on 2026-12-03, so rate limiting is the only bot control on sign-in.

## Consequences

- The earlier limitation that one origin-wide cookie served every tenant is resolved by the per-tenant cookie path (see Update).
- The `access_token` is consumed by `userinfo` only. No other route accepts the `aegisid-oidc-access` audience.
- No per-client scope allow-list. Any registered client may request any of `openid`, `profile` or `email`. This is a known gap.
- `/oidc/userinfo` has no rate limit. It is guarded by the access token, and clients share IPs.
- The `id_token` is signed with the same key as the dashboard tokens (ADR 0004). Clients cannot check it yet, because discovery and JWKS are not built.
- Rule gaps against AGENTS.md: `/oidc/authorize` has no rate limit. None of `/login/options`, `/login/verify` or `/oidc/token` has a Turnstile check.
- Not built: consent screen (authorize sends the user on without asking), refresh tokens, JWKS, discovery, end-session, per-client scope allow-list, personal attributes beyond username and email, CORS for browser-based clients on `/token`, a client admin API, a session revocation UI, and sliding session expiry.
- The flow is partial and not conformance-tested. This ADR does not claim OIDC conformance or AAL2 compliance.

## Update (2026-12-05)

The cookie is now scoped per tenant. This section replaces the cookie rules in the Decision above, which are kept for history.

- The cookie is `__Secure-aegis_session` on https and `aegis_session` on http (local dev). Its `Path` is `/t/<slug>`. It keeps `HttpOnly`, `SameSite=Lax`, `Secure` on https, and an 8 hour absolute lifetime.
- Each tenant has its own cookie, so one browser can hold one session per tenant. The browser sends a tenant's cookie only to that tenant's paths. The server also checks `tenant_id` on every session lookup.
- `__Host-` was dropped. It requires `Path=/`, which would make one tenant's cookie replace another's. `__Secure-` requires only the `Secure` flag.
- Sign-in and logout also clear the old origin-wide cookie (`__Host-aegis_session` on https, `aegis_session` on http, both with `Path=/`), so a stale cookie cannot shadow the scoped one.
- `requireSession` (`src/worker/lib/session.ts`) guards the signed-in routes under the `dash` router at `/t/:slug/api/v1/dash` (`src/worker/dash/index.ts`). It checks the slug, then for non-GET requests requires `Content-Type: application/json` (`415` otherwise), then requires a session for this tenant (`401` otherwise). It sets `c.var.session`. Its error responses use `Cache-Control: no-store`.
- CSRF rule: a cross-site HTML form cannot send `Content-Type: application/json` without a CORS preflight. The header check is the guard on top of `SameSite=Lax`. Clients must send the header on every non-GET request to a session route. A new route that uses the cookie must be added under the `dash` router so `requireSession` applies.
- `GET /dash/me`, `POST /dash/totp/enroll`, `POST /dash/totp/confirm` and `POST /dash/email` replace the dashboard Bearer token routes under `/t/:slug/api/v1/` (see ADR 0006). The old paths return `404`.

## Update (2026-12-29)

Scopes are now standard names in requests, codes, tokens and the admin API. This section updates the scope rules in the Decision above, which are kept for history.

- `scope` is a space-separated, case-sensitive list of names: `openid`, `profile` and `email`. It must include `openid`.
- A per-app mask format was used from 2026-12-09. It is no longer accepted. Masks get `invalid_scope` on `/authorize`, and access tokens issued with a mask get `403` on `userinfo`.
- Unknown names are still dropped and duplicates removed. A supported name that is disabled for the app is rejected with `invalid_scope`.
- Each app now has an allowlist of enabled names, set with the `scopes` field of the admin API. This replaces the per-client scope allow-list gap in the Consequences above.
- `/token` rechecks the granted names against the allowlist, rejects a name disabled since authorization with `invalid_grant`, and returns the names as `scope`. The `access_token` carries the same `scope`.
- `oidc_client_scopes.scope_slot` is unused. New rows store `scope_slot = scope_id`. The column is kept because migration `0011` made it immutable.

## Update (2026-12-29): app status and editing

Apps have an on/off status and can be edited in the admin API. This section adds to the Decision above and does not change the older updates.

- `oidc_clients.status` is `active` or `disabled`. Migration `0016_oidc_client_status.sql` adds it with the default `active`, so existing apps stay active.
- `findOidcClient` returns only active apps. `/authorize`, `/token` and `/userinfo` therefore refuse a disabled app in the same way as an unknown one. Sign-in works again with the same client ID after the app is enabled.
- `PATCH /t/:slug/api/v1/admin/services/:clientUuid` changes an app's name, redirect URI, scopes and status. It needs step-up, because a stolen admin cookie could otherwise point an app at another site or turn it off. The batch checks the app's stored values, so a concurrent change returns `409`. A request that changes nothing records no audit event.
- Changing the redirect URI, or disabling the app, deletes the app's unused authorization codes. A code issued for the old URI cannot be exchanged after the change.
- A scope removed from an app makes access tokens that carry it fail at `/userinfo`. Codes that carry it fail at `/token`.
- A scope added by an edit gets the app's next free `scope_slot` (highest plus one), not its catalog ID. Registration still stores `scope_slot = scope_id`.
- Apps may keep sessions they already have. ID tokens already issued stay valid until they expire, up to 60 minutes. UserInfo refuses a disabled app's access tokens at once, but a service that only verifies the signature accepts them until they expire.
- The client ID and `clientUuid` never change. Apps are disabled, not deleted, and the API does not offer deletion.
- Three audit kinds record app changes: `oidc_client_updated`, `oidc_client_disabled` and `oidc_client_enabled`.
- Migration `0016` must be applied to the production D1 database before the Worker is deployed. Previews use that database, and the Worker reads the new column on every `/authorize`, `/token` and `/userinfo` request.
- The API reference is in [admin API](../api/v1/admin/README.md#patch-tslugapiv1adminservicesclientuuid).

## Registering a client

There is no admin API yet. Add a client with SQL. `cf d1 query` has no `--local` mode, so use `sqlite3` on the local state file (created by `pnpm dev`), and `cf d1 query` without `--local` for the deployed D1 database.

```sh
sqlite3 .cloudflare/state/v3/d1/miniflare-D1DatabaseObject/[0-9a-f]*.sqlite "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at) VALUES ('<tenant uuid>', '<client id>', '<name>', '<redirect uri>', <epoch ms>)"
# deployed: pnpm exec cf d1 query 6b492111-7b13-44a4-b4fa-7ee471ae7686 --sql "INSERT INTO oidc_clients (tenant_id, client_id, name, redirect_uri, created_at) VALUES ('<tenant uuid>', '<client id>', '<name>', '<redirect uri>', <epoch ms>)"
```

- `tenant_id` is the tenant's UUID (`tenants.id`), not the slug.
- `client_id` must be unique within the tenant.
- `created_at` is epoch milliseconds, for example from `Date.now()`.
- `redirect_uri` must start with `https://`. For a local app, `http://localhost` or `http://127.0.0.1` with a port is allowed. The Worker does not check this rule. The operator must follow it.
- Do not use single quotes in the values. The SQL above does not escape them.

## Update (2026-12-29): discovery, JWKS and the admin API

The statements that discovery, JWKS and a client admin API are not built are out of date. These exist now:

- Discovery: `GET /t/:slug/.well-known/openid-configuration`. It lists the JWKS URI `/t/:slug/api/v1/oidc/jwks`, so clients can check the `id_token` signature.
- Apps are registered with `POST /t/:slug/api/v1/admin/services` (see the admin API), so the SQL steps in "Registering a client" are no longer needed.

The rest of the Consequences and Not built lists still apply.
