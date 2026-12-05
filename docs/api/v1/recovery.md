# Recovery API: email recovery, TOTP enrollment, email verification

Source: `src/worker/recover/index.ts` (routes), `src/worker/lib/auth.ts` (`requireToken`), `src/worker/lib/turnstile.ts` (`requireTurnstile`), `src/worker/lib/totp.ts`, `src/worker/lib/jwt.ts`. Mounted at `/t/:slug/api/v1` by `src/worker/index.ts`. These routes are **not dev-gated**. Design background: [ADR 0006](../../adr/0006-email-recovery.md), [ADR 0007](../../adr/0007-turnstile-bot-protection.md).

This page describes the implementation's behavior only. It makes no claim of AAL2 (NIST SP 800-63B) compliance or OIDC conformance.

Examples use the local origin `http://localhost:5173` and the tenant slug `acme`.

## Route summary

| Method | Path | Access | Middleware, in order | Purpose |
| --- | --- | --- | --- | --- |
| POST | `/recover/request` | Public | `authRateLimit`, `requireTurnstile("recover_request")` | Email a recovery link |
| POST | `/recover` | Public | `authRateLimit`, `requireTurnstile("recover")` | Exchange link token and TOTP code for a recovery token |
| POST | `/email/verify` | Public | `authRateLimit`, `requireTurnstile("email_verify")` | Consume an email verification link |
| POST | `/totp/enroll` | Dashboard token | `authRateLimit`, `requireToken("aegisid-dashboard")` | Start TOTP enrollment |
| POST | `/totp/confirm` | Dashboard token | `authRateLimit`, `requireToken("aegisid-dashboard")` | Finish TOTP enrollment |
| POST | `/email` | Dashboard token | `authRateLimit`, `requireToken("aegisid-dashboard")` | Send a verification link to a new address |

All six accept and return JSON. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Current status

- `POST /recover` returns a recovery token (audience `aegisid-recovery`, scope `register_passkey`). **No route in `src/worker` accepts that audience or scope yet.** `requireToken` can enforce a scope, but no route passes one. Nothing consumes the recovery token on the server side.
- Recovery does not revoke or remove any passkey.
- The SPA passkey step of the recovery page is mocked; it does not call the API with the recovery token.

## Recovery flow

1. A user has a verified email and confirmed TOTP, set up with a dashboard token: `POST /email`, then the emailed link to `POST /email/verify`, then `POST /totp/enroll` and `POST /totp/confirm`.
2. `POST /recover/request` with the email. If it matches, the server emails a link `<origin>/t/<slug>/recovery#token=<token>`. The token is in the URL fragment.
3. `POST /recover` with the link token and a current TOTP code. On success the server returns a recovery token and emails the account a notice.

## Common behavior

### Path parameter

`:slug` must match `^[a-z0-9-]{1,63}$`. A bad slug returns `400` (see each route for the body). A valid slug with no tenant returns `404 {"ok": false, "error": "Unknown tenant"}` on the routes noted below, and the generic `400` on `/recover`.

### Request body

Parsed as JSON. A body that is not valid JSON, or not an object, is treated as `{}`.

### Rate limiting

Every route runs `authRateLimit` first: 10 requests per 60 seconds, keyed by tenant slug and `cf-connecting-ip` (or `unknown`). Exceeded: `429`, header `Retry-After: 60`, body `{"ok": false, "error": "Too many requests"}`. If the limiter binding throws, the request is allowed and the error is logged ([ADR 0005](../../adr/0005-rate-limiting.md)). Requests that later fail Turnstile or validation still count.

### Turnstile (public routes)

The client sends the Turnstile token in the `cf-turnstile-response` header. `requireTurnstile(action)` runs after `authRateLimit` and **before** body validation. It fails closed:

| Status | Body | Condition |
| --- | --- | --- |
| `403` | `{"ok": false, "error": "Verification failed"}` | Header missing or over 2048 characters; `TURNSTILE_SECRET` or `TURNSTILE_HOSTNAMES` unset; siteverify unreachable, non-2xx, or not JSON; or `success` is not `true`, `action` differs from the route's action, or `hostname` is not allowed by `TURNSTILE_HOSTNAMES` |

Every failure returns the same body. Because Turnstile runs first, a request with no token gets `403` even if its body is also invalid. Turnstile tokens are single use. Siteverify has a 10 second timeout. `TURNSTILE_HOSTNAMES` is comma-separated; `*.<suffix>` matches exactly one DNS label.

### Dashboard token (authed routes)

`requireToken("aegisid-dashboard")` requires `Authorization: Bearer <jwt>`. The JWT must be ES256, signed by `JWT_PRIVATE_JWK`, unexpired, with issuer `<origin>/t/<slug>` and audience `aegisid-dashboard` (the token returned by dev passkey `login/verify`). Any failure returns the same response:

| Status | Body |
| --- | --- |
| `401` | `{"ok": false, "error": "Unauthorized"}` |

A recovery token (audience `aegisid-recovery`) is rejected here. The user is taken from the token's `sub`, never from the body.

### Tokens in `recovery_tokens`

Link tokens come from `randomToken()` and only their SHA-256 hash is stored (`recovery_tokens.token_hash`). They are single use and expire 15 minutes after creation (`LINK_TTL_MS`). Creating a token also deletes expired rows. The raw token is never logged.

### Email address rules

An `email` value must be a string. It is trimmed and lowercased, must be at most 254 characters, and must match `^[^\s@,;<>()[\]\\":]+@[^\s@,;<>()[\]\\":]+\.[^\s@,;<>()[\]\\":]+$`. Otherwise the route returns `400 {"ok": false, "error": "A valid email is required"}`.

### Link origin

Links use `expectedOrigin(RP_ORIGIN, request URL)`, never the `Host` header. If `RP_ORIGIN` is a wildcard and the request host does not resolve to one DNS label, the origin still contains `*`. `/recover/request` then sends nothing, and `/email` returns `503` (see below).

### TOTP

RFC 6238: HMAC-SHA1, 6 digits, 30 second step. A code is accepted for the previous, current and next step. A code must be a string of exactly 6 digits, otherwise it never matches. A step at or below `users.totp_last_step` is rejected, so a code cannot be replayed. Secrets are 20 random bytes, stored AES-GCM encrypted under `TOTP_ENC_KEY` with AAD `<tenantId>:<userId>`.

---

## POST /t/:slug/api/v1/recover/request

Public. Asks for a recovery link.

**Headers:** `cf-turnstile-response` (action `recover_request`).

**Body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `email` | string | Yes | See [Email address rules](#email-address-rules) |

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | Body is valid. Returned whether or not an account matched, and even if a database or mail error occurred (it is logged without the address or token). |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "A valid email is required"}` | Email missing or invalid. |
| `403` | `{"ok": false, "error": "Verification failed"}` | Turnstile failed. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |

**Side effects.** Only when the tenant exists, the origin has no `*`, and a user in that tenant has this `email` with `email_verified_at` and `totp_enrolled_at` both set: a `recover` token row is created and an email "Recover your account" is sent from `AegisID <aegis@lmnfrs.org>` with the link `<origin>/t/<slug>/recovery#token=<token>`, valid 15 minutes. In every other case nothing is sent and the response is the same.

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/recover/request \
  -H 'Content-Type: application/json' \
  -H 'cf-turnstile-response: <turnstile token>' \
  -d '{"email":"user@example.com"}'
```

---

## POST /t/:slug/api/v1/recover

Public. Exchanges the emailed link token plus a current TOTP code for a recovery token.

**Headers:** `cf-turnstile-response` (action `recover`).

**Body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `token` | string | Yes | The raw token from the link fragment. Non-string gives the generic failure. |
| `code` | string | Yes | 6-digit TOTP code. |

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true, "token": "<jwt>", "expiresAt": <ms epoch>}` | Token and code valid. |
| `400` | `{"ok": false, "error": "Invalid or expired"}` | Every failure: bad slug, unknown tenant, `token` not a string, no matching unexpired `recover` token for this tenant, more than 5 attempts on the token, user missing or TOTP not enrolled, wrong or replayed code, and any unexpected exception. |
| `403` | `{"ok": false, "error": "Verification failed"}` | Turnstile failed. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |

The failure body is identical for all `400` cases, so the response does not distinguish them.

**Processing order**

1. Look up a `recover` token row by hash, tenant and expiry.
2. Increment `attempts` on the row. If the new count is above 5, delete the row and fail. The token allows 5 checked attempts; the 6th burns it without checking the code.
3. Load the user, decrypt the TOTP secret, verify the code.
4. Advance `totp_last_step` with a conditional `UPDATE`, so two concurrent requests with the same code cannot both succeed.
5. Delete the token row, sign the recovery token, send the notice email.

A wrong code does not delete the token; it only uses an attempt.

**Recovery token** (`expiresAt` is `exp * 1000`)

| Claim | Value |
| --- | --- |
| `iss` | `<origin>/t/<slug>` |
| `aud` | `aegisid-recovery` |
| `sub` | The user id |
| `preferred_username` | The username |
| `scope` | `register_passkey` |
| `iat`, `exp` | `exp - iat` is 600 seconds |
| `jti` | Random UUID |

**Side effects.** Consumes the link token. Updates `users.totp_last_step`. If the user has an `email`, sends "Account recovery was used" to it; a failure to send is logged and does not change the response. This route does not check for an unresolved wildcard origin, so `iss` could contain `*` in that case.

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/recover \
  -H 'Content-Type: application/json' \
  -H 'cf-turnstile-response: <turnstile token>' \
  -d '{"token":"<token from link>","code":"123456"}'
```

---

## POST /t/:slug/api/v1/email/verify

Public. Consumes an email verification link and sets the user's email. The link token alone authorizes this; it was only sent to the address being verified.

**Headers:** `cf-turnstile-response` (action `email_verify`).

**Body**

| Field | Type | Required |
| --- | --- | --- |
| `token` | string | Yes |

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | Token valid, `users.email` and `email_verified_at` set. |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "Invalid or expired"}` | `token` not a string; no matching `verify_email` token for this tenant; token expired or has no email; the `UPDATE` changed no row; or any other exception. |
| `404` | `{"ok": false, "error": "Unknown tenant"}` | Valid slug, no such tenant. |
| `409` | `{"ok": false, "error": "This email cannot be used"}` | Another user in the tenant already holds this address (unique index `users_email_unique` on `(tenant_id, email)`). |
| `403` | `{"ok": false, "error": "Verification failed"}` | Turnstile failed. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |

**Behavior to know**

- The token row is deleted (`DELETE ... RETURNING`) **before** the user is updated. A `409`, or an error after the delete, still consumes the token. An expired token is also consumed.
- The user and address come from the token row, not from the request.
- The route does not check whether the user already has a verified email. A later link replaces `users.email`.
- The route reveals whether a tenant slug exists (`404` versus `400`).

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/email/verify \
  -H 'Content-Type: application/json' \
  -H 'cf-turnstile-response: <turnstile token>' \
  -d '{"token":"<token from link>"}'
```

---

## POST /t/:slug/api/v1/totp/enroll

Dashboard token. Starts TOTP enrollment for the token's user.

**Body:** none read.

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true, "otpauth": "<otpauth:// URI>", "secret": "<base32>"}` | New secret generated and stored encrypted, not yet active. |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | Dashboard token missing or invalid. |
| `404` | `{"ok": false, "error": "Unknown tenant"}` or `{"ok": false, "error": "Unknown user"}` | Tenant or the token's user not found. |
| `409` | `{"ok": false, "error": "TOTP is already enrolled"}` | `totp_enrolled_at` is set. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "<error message>"}` | Unexpected exception. The raw message is returned. |

The `otpauth` URI has issuer `RP_NAME`, account the username, `algorithm=SHA1`, `digits=6`, `period=30`. `secret` is the same secret, base32 encoded. **Calling this again before confirmation replaces the pending secret.**

---

## POST /t/:slug/api/v1/totp/confirm

Dashboard token. Activates the pending TOTP secret.

**Body**

| Field | Type | Required |
| --- | --- | --- |
| `code` | string | Yes (6 digits) |

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | Code valid. Sets `totp_enrolled_at` and `totp_last_step`. |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "Start TOTP enrollment first"}` | No pending secret. |
| `400` | `{"ok": false, "error": "Invalid code"}` | Code wrong or not 6 digits. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | Dashboard token missing or invalid. |
| `404` | `{"ok": false, "error": "Unknown tenant"}` or `{"ok": false, "error": "Unknown user"}` | Tenant or user not found. |
| `409` | `{"ok": false, "error": "TOTP is already enrolled"}` | Already enrolled, including a lost race on the conditional `UPDATE`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "<error message>"}` | Unexpected exception. The raw message is returned. |

There is no attempt counter on this route beyond the rate limit.

---

## POST /t/:slug/api/v1/email

Dashboard token. Sends a verification link to a new address. `users.email` does not change until the link is used at `POST /email/verify`.

**Body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `email` | string | Yes | See [Email address rules](#email-address-rules) |

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | Token created and email sent. |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "A valid email is required"}` | Email missing or invalid. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | Dashboard token missing or invalid. |
| `404` | `{"ok": false, "error": "Unknown tenant"}` | Tenant not found. |
| `409` | `{"ok": false, "error": "This email cannot be used"}` | Another user in the tenant already has this address. Generic on purpose. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `503` | `{"ok": false, "error": "Email links are unavailable for this origin"}` | Link origin contains `*`. |
| `500` | `{"ok": false, "error": "<error message>"}` | Unexpected exception. The raw message is returned. |

**Side effects.** Creates a `verify_email` token row bound to the user and the address, and sends "Verify your email" with the link `<origin>/t/<slug>/verify-email#token=<token>`, valid 15 minutes. Several outstanding links can exist at once. The duplicate check looks only at `users.email`, not at other pending links.

---

## Data

Migration `migrations/0002_recovery.sql`.

**`users`** gains nullable columns: `email TEXT`, `email_verified_at INTEGER`, `totp_secret_enc BLOB`, `totp_enrolled_at INTEGER`, `totp_last_step INTEGER`. Partial unique index `users_email_unique` on `(tenant_id, email) WHERE email IS NOT NULL`. Emails are stored lowercased by the application.

**`recovery_tokens`**: `id TEXT PRIMARY KEY`, `tenant_id`, `user_id`, `token_hash BLOB NOT NULL UNIQUE`, `kind` (`recover` or `verify_email`), `email TEXT` (set for `verify_email`), `attempts INTEGER NOT NULL DEFAULT 0`, `expires_at INTEGER NOT NULL` (ms epoch). Foreign key `(tenant_id, user_id)` to `users` with `ON DELETE CASCADE`.

## Configuration

| Name | Kind | Purpose |
| --- | --- | --- |
| `TOTP_ENC_KEY` | Secret | 32 bytes, base64url. Encrypts TOTP secrets. Losing it makes enrolled secrets unreadable. No rotation. |
| `TURNSTILE_SECRET` | Secret | Turnstile siteverify secret. |
| `TURNSTILE_HOSTNAMES` | Var | Allowed hostnames. `aegis.lmnfrs.org` in production, `*.aegis.lmnfrs.org` in previews, `localhost` in `.dev.vars.example`. |
| `JWT_PRIVATE_JWK` | Secret | Signs and verifies tokens. |
| `RP_NAME`, `RP_ORIGIN` | Var | `otpauth` issuer and link origin. |
| `EMAIL` | Binding | `send_email`, used for all mail. |
| `AUTH_LIMITER` | Binding | Rate limit. |

`/t/*/api/*` is already in `run_worker_first`, so these routes reach the Worker.
