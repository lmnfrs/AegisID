# Recovery API: email recovery and email verification

Source: `src/worker/recover/index.ts` (routes), `src/worker/recover/shared.ts` (helpers), `src/worker/lib/turnstile.ts` (`requireTurnstile`), `src/worker/lib/totp.ts`, `src/worker/lib/jwt.ts`. Mounted at `/t/:slug/api/v1` by `src/worker/index.ts`. These routes are **not dev-gated**. Design background: [ADR 0006](../../../adr/0006-email-recovery.md), [ADR 0007](../../../adr/0007-turnstile-bot-protection.md).

The signed-in routes for TOTP enrollment and email change are in [dash.md](../dash/README.md). They use the cookie session, not a Bearer token.

This page describes the implementation's behavior only. It makes no claim of AAL2 (NIST SP 800-63B) compliance or OIDC conformance.

Examples use the local origin `http://localhost:5173` and the tenant slug `acme`.

## Route summary

| Method | Path | Access | Middleware, in order | Purpose |
| --- | --- | --- | --- | --- |
| POST | `/recover/request` | Public | `authRateLimit`, `requireTurnstile("recover_request")` | Email a recovery link |
| POST | `/recover` | Public | `authRateLimit`, `requireTurnstile("recover")` | Exchange link token and TOTP code for a recovery token |
| POST | `/recover/assisted` | Public | `authRateLimit`, `requireTurnstile("recover_assisted")` | Exchange an admin-issued link for a recovery token, without TOTP |
| POST | `/recover/assisted/request` | Public | `authRateLimit`, `requireTurnstile("recover_assisted_request")` | Ask for an assisted recovery by email. Sends nothing and grants nothing |
| POST | `/recover/passkey/options` | Recovery token | `authRateLimit`, `requireTurnstile("recover_passkey_options")`, `requireToken(RECOVERY_AUDIENCE, "register_passkey")` | Registration options for the new passkey |
| POST | `/recover/passkey/verify` | Recovery token | `authRateLimit`, `requireTurnstile("recover_passkey_verify")`, `requireToken(RECOVERY_AUDIENCE, "register_passkey")` | Register the new passkey, retire all others |
| POST | `/email/verify` | Public | `authRateLimit`, `requireTurnstile("email_verify")` | Consume an email verification link |

All routes accept and return JSON. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Current status

- `POST /recover` returns a recovery token (audience `aegisid-recovery`, scope `register_passkey`) and stores its `jti` in `recovery_grants`. Only `/recover/passkey/options` and `/recover/passkey/verify` accept it.
- The recovery token is single use: `/recover/passkey/verify` succeeds only while the grant row exists, and deletes it in the same D1 batch that registers the new passkey.
- A successful verify **deletes every other credential and every session of the user**, records a `passkey_recovered` event, and emails a notice. If the user has no email on file, no notice is sent.
- Assisted recovery (an admin-issued link, [ADR 0011](../../../adr/0011-assisted-recovery.md)) has the same flow except that it does not need TOTP. Its completion also removes TOTP. See [POST /recover/assisted](#post-tslugapiv1recoverassisted).
- A signed-out user can ask for an assisted recovery with [POST /recover/assisted/request](#post-tslugapiv1recoverassistedrequest). The request only adds the user to the admin's list. It sends no email and grants nothing. Completing any recovery removes the user's open request, including through `POST /recover/passkey/verify`.
- A suspended user gets the same answers as an unknown account. `POST /recover/request` sends nothing and still returns `200`, `POST /recover` returns the generic `400`, and the `/recover/passkey/*` routes return `401`. Assisted links stop working too. See [suspension](../admin/README.md#post-tslugapiv1adminusersstatus).
- Not tested end to end yet: there is no test runner. Verify manually with a virtual authenticator.

## Recovery flow

1. A user has a verified email and confirmed TOTP. A signed-in user sets these up with the [dash routes](../dash/README.md): `POST /dash/email`, then the emailed link to `POST /email/verify`, then `POST /dash/totp/enroll` and `POST /dash/totp/confirm`.
2. `POST /recover/request` with the email. If it matches, the server emails a link `<origin>/t/<slug>/recovery#token=<token>`. The token is in the URL fragment.
3. `POST /recover` with the link token and a current TOTP code. On success the server returns a recovery token and emails the account a notice.

**Assisted recovery.** A user who has lost both passkeys and TOTP can be sent a link by a tenant admin ([admin API](../admin/README.md#post-tslugapiv1adminusersidrecovery)). The link is `<origin>/t/<slug>/recovery#assist=<token>` and works once, within 15 minutes. The user exchanges it with `POST /recover/assisted` (no TOTP) and then registers a passkey with the same passkey routes.

**Asking for assisted recovery.** A user who cannot sign in and has no TOTP can ask for help without waiting for a link. They send their email address to `POST /recover/assisted/request`. The reply is the same for every valid address, so it does not show whether an account exists. The page tells the user to contact an administrator. A stored request only appears in the admin's list, which is the admin's cue to check the person's identity and then issue a link. Only an active user with a verified email and at least one passkey gets a request stored. See [POST /recover/assisted/request](#post-tslugapiv1recoverassistedrequest).

## Common behavior

### Path parameter

`:slug` must match `^[a-z0-9-]{1,63}$`. A bad slug returns `400` (see each route for the body). A valid slug with no tenant returns `404 {"ok": false, "error": "Unknown tenant"}` on the routes noted below, and the generic `400` on `/recover`.

### Request body

Parsed as JSON. A body that is not valid JSON, or not an object, is treated as `{}`.

### Response caching

Every `/recover*` and `/email/verify` response carries `Cache-Control: no-store`.

### Rate limiting

Every route runs `authRateLimit` first: 10 requests per 60 seconds, keyed by tenant slug and `cf-connecting-ip` (or `unknown`). Exceeded: `429`, header `Retry-After: 60`, body `{"ok": false, "error": "Too many requests"}`. If the limiter binding throws, the request is allowed and the error is logged ([ADR 0005](../../../adr/0005-rate-limiting.md)). Requests that later fail Turnstile or validation still count.

### Turnstile (public routes)

The client sends the Turnstile token in the `cf-turnstile-response` header. `requireTurnstile(action)` runs after `authRateLimit` and **before** body validation. It fails closed:

| Status | Body | Condition |
| --- | --- | --- |
| `403` | `{"ok": false, "error": "Verification failed"}` | Header missing or over 2048 characters; `TURNSTILE_SECRET` or `TURNSTILE_HOSTNAMES` unset; siteverify unreachable, non-2xx, or not JSON; or `success` is not `true`, `action` differs from the route's action, or `hostname` is not allowed by `TURNSTILE_HOSTNAMES` |

Every failure returns the same body. Because Turnstile runs first, a request with no token gets `403` even if its body is also invalid. Turnstile tokens are single use. Siteverify has a 10 second timeout. `TURNSTILE_HOSTNAMES` is comma-separated; `*.<suffix>` matches exactly one DNS label.

### Signed-in routes

TOTP enrollment and email change use the cookie session, not a Bearer token. See [dash.md](../dash/README.md).

### Tokens in `recovery_tokens`

Link tokens come from `randomToken()` and only their SHA-256 hash is stored (`recovery_tokens.token_hash`). They are single use and expire 15 minutes after creation (`LINK_TTL_MS`). Creating a token also deletes expired rows. The raw token is never logged.

### Email address rules

An `email` value must be a string. It is trimmed and lowercased, must be at most 254 characters, and must match `^[^\s@,;<>()[\]\\":]+@[^\s@,;<>()[\]\\":]+\.[^\s@,;<>()[\]\\":]+$`. Otherwise the route returns `400 {"ok": false, "error": "A valid email is required"}`.

### Link origin

Links use `expectedOrigin(RP_ORIGIN, request URL)`, never the `Host` header. If `RP_ORIGIN` is a wildcard and the request host does not resolve to one DNS label, the origin still contains `*`. `/recover/request` then sends nothing, and `POST /dash/email` returns `503` (see [dash.md](../dash/README.md)).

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

**Side effects.** Consumes the link token. Updates `users.totp_last_step`. If the user has an `email`, sends "Account recovery was used" to it; a failure to send is logged and does not change the response. If the origin still contains `*`, the route answers the generic `400` before it spends an attempt, so no `iss` containing `*` is issued.

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/recover \
  -H 'Content-Type: application/json' \
  -H 'cf-turnstile-response: <turnstile token>' \
  -d '{"token":"<token from link>","code":"123456"}'
```

---

## POST /t/:slug/api/v1/recover/assisted

Public. Exchanges an admin-issued link ([ADR 0011](../../../adr/0011-assisted-recovery.md)) for a recovery token. There is no TOTP step. The link works once.

**Headers:** `cf-turnstile-response` (action `recover_assisted`).

**Body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `token` | string | Yes | The raw token from the link fragment (`#assist=`). Non-string gives the generic failure. |

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true, "token": "<jwt>", "expiresAt": <ms epoch>}` | Link is valid and the grant was stored. |
| `400` | `{"ok": false, "error": "Invalid or expired"}` | Every failure: bad slug, unknown tenant, `token` not a string, no matching link, link expired, already opened, completed or cancelled, user not active or without a verified email, unresolved wildcard origin, grant refused because the recovery was cancelled in the meantime, and any unexpected exception. |
| `403` | `{"ok": false, "error": "Verification failed"}` | Turnstile failed. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |

Unlike `POST /recover/request`, a bad slug or unknown tenant returns the generic `400` here, not `Invalid tenant slug` or `Unknown tenant`.

**Processing order**

1. Look up the link by hash, tenant, expiry and state, then mark it opened in one conditional `UPDATE`. The update only matches a link that is not opened, completed or cancelled and whose user is active with a verified email. Two requests cannot both succeed.
2. Load the user and store a `recovery_grants` row with `assisted_recovery_id` set. The row is only inserted while the recovery is not cancelled.
3. If the user has an email, send "Account recovery was used". A failure is logged and does not change the response.

A link that is opened but fails later stays opened and cannot be used again. The admin must issue a new link.

**Recovery token.** The same token as `POST /recover` (audience `aegisid-recovery`, scope `register_passkey`, 600 seconds, `iss` `<origin>/t/<slug>`). Its `jti` is the grant, and the grant lets `/recover/passkey/verify` register a passkey.

**Side effects.** Marks the link opened. Sends the notice email. Writes no activity event.

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/recover/assisted \
  -H 'Content-Type: application/json' \
  -H 'cf-turnstile-response: <turnstile token>' \
  -d '{"token":"<token from link>"}'
```

### Assisted recovery cancellation

Cancelling is automatic in these cases:

- Issuing another assisted recovery for the same user cancels the earlier one if it is still pending or opened, and deletes its grants. No `recovery_cancelled` event is written for it.
- Completing any recovery, self-service (`POST /recover/passkey/verify` with a self-service grant) or assisted, cancels the user's other open assisted recoveries. Open means pending, or opened less than 10 minutes ago. A grant row of a cancelled assisted recovery may remain until it expires, but the passkey routes reject it with `401`.
- If the notification email cannot be sent when the recovery is issued, the new recovery is cancelled, its grants are deleted, and the admin route returns `502`. No `recovery_cancelled` event is written. The `recovery_issued` event stays.

An admin can also cancel a recovery explicitly. It records `recovery_cancelled`. See the [admin API](../admin/README.md#post-tslugapiv1adminrecoveriesidcancel).

## POST /t/:slug/api/v1/recover/assisted/request

Public. Asks for an assisted recovery by email address. Use it when the user cannot sign in and has no TOTP code, so no emailed link is needed first. The request grants no access and does not prove identity. It only adds the user to the admin's list of [open requests](../admin/README.md#get-tslugapiv1adminrecovery-requests). An admin decides whether to issue a link.

**Headers:** `cf-turnstile-response` (action `recover_assisted_request`).

**Body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `email` | string | Yes | See [Email address rules](#email-address-rules) |

**Behavior**

- A request is stored only for an active user in this tenant who has a verified email matching `email` and at least one passkey. Any other address, including an unknown one, is accepted with the same reply and nothing is stored.
- A user has at most one open request. Repeating the request while it is open does not extend it or create another one. A request expires 7 days after it was made. After that, a new request replaces it.
- It sends no email, writes no activity event, and changes nothing on the account: passkeys, sessions, TOTP and status are unchanged.
- The request is removed when the user completes any recovery, or when an admin issues a link and the email is sent, or when an admin dismisses it.
- A database error is logged without the address and still returns the same `200`.

**Responses**

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | Body has a valid email. Returned for every valid address, whether or not it matched an account, and also after a database error. Sent with `Cache-Control: no-store`. |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "A valid email is required"}` | Email missing or invalid. |
| `403` | `{"ok": false, "error": "Verification failed"}` | Turnstile failed. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/recover/assisted/request \
  -H 'Content-Type: application/json' \
  -H 'cf-turnstile-response: <turnstile token>' \
  -d '{"email":"user@example.com"}'
```

---

## POST /t/:slug/api/v1/recover/passkey/options

Recovery token. Returns WebAuthn registration options for the new passkey. `options.user.name` and `options.user.displayName` are both `<username> (<tenant name>)` (ADR 0014).

**Headers:** `Authorization: Bearer <recovery token>`, `cf-turnstile-response` (action `recover_passkey_options`). **Body:** `{}`.

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true, "challengeId": "<id>", "options": {...}}` | Grant is live. Existing credentials are listed in `excludeCredentials`. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | Token missing, invalid, wrong audience, scope, tenant or user; or the grant is spent or expired. |
| `403` / `429` | as above | Turnstile failed / rate limit. |

## POST /t/:slug/api/v1/recover/passkey/verify

Recovery token. Verifies the attestation, then in **one D1 batch**: inserts the new credential (only while the grant is live), deletes the user's other credentials and sessions, records `passkey_recovered`, and deletes the grant.

**Assisted recovery.** When the grant was issued by `POST /recover/assisted`, the same batch also clears `totp_secret_enc`, `totp_enrolled_at` and `totp_last_step`, deletes any `pending_totp` row, deletes the user's other recovery grants, and sets `completed_at` on that assisted recovery. The user must set up TOTP again. The notice email then also says that the authenticator app was removed. Self-service recovery keeps TOTP. Either kind of completion cancels the user's other open assisted recoveries (see [cancellation](#assisted-recovery-cancellation)). It also deletes the user's open assisted recovery request, if there is one (see [POST /recover/assisted/request](#post-tslugapiv1recoverassistedrequest)).

**Headers:** `Authorization: Bearer <recovery token>`, `cf-turnstile-response` (action `recover_passkey_verify`).

**Body:** `{"challengeId": string, "response": <RegistrationResponseJSON>, "nickname": string (1-64 chars)}`

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | New passkey stored; old credentials and sessions removed. |
| `400` | `nickname must be 1-64 characters`, `response is required`, `Unknown, expired or already used challenge`, `Registration not verified` | Bad input or failed verification. A failed verification does not spend the grant, so the user can retry within the token's 10 minutes. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | As for options, or the grant was spent between the check and the batch. |
| `409` | `Passkey already registered` | Credential ID already exists. |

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
| `400` | `{"ok": false, "error": "Invalid or expired"}` | `token` not a string; no matching `verify_email` token for this tenant; token expired or has no email; the user is not `active` (suspended); the `UPDATE` changed no row; or any other exception. |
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

## Data

Migration `migrations/0002_recovery.sql`.

**`users`** gains nullable columns: `email TEXT`, `email_verified_at INTEGER`, `totp_secret_enc BLOB`, `totp_enrolled_at INTEGER`, `totp_last_step INTEGER`. Partial unique index `users_email_unique` on `(tenant_id, email) WHERE email IS NOT NULL`. Emails are stored lowercased by the application.

Migration `migrations/0015_assisted_recoveries.sql` adds `assisted_recoveries` (one row per issued link, kept as history, with `token_hash`, `opened_at`, `completed_at` and `cancelled_at`) and a nullable `recovery_grants.assisted_recovery_id`. Self-service grants leave it `NULL`.

Migration `migrations/0020_recovery_requests.sql` adds `recovery_requests`: `id`, `tenant_id`, `user_id`, `created_at` (ms epoch). There is at most one row per user, unique on `(tenant_id, user_id)`, with a foreign key to `users` that cascades. Expiry is computed from `created_at` when read. Closed requests are deleted, not marked.

**`recovery_tokens`**: `id TEXT PRIMARY KEY`, `tenant_id`, `user_id`, `token_hash BLOB NOT NULL UNIQUE`, `kind` (`recover` or `verify_email`), `email TEXT` (set for `verify_email`), `attempts INTEGER NOT NULL DEFAULT 0`, `expires_at INTEGER NOT NULL` (ms epoch). Foreign key `(tenant_id, user_id)` to `users` with `ON DELETE CASCADE`.

## Configuration

| Name | Kind | Purpose |
| --- | --- | --- |
| `TOTP_ENC_KEY` | Secret | 32 bytes, base64url. Encrypts TOTP secrets. Losing it makes enrolled secrets unreadable. No rotation. |
| `TURNSTILE_SECRET` | Secret | Turnstile siteverify secret. |
| `TURNSTILE_HOSTNAMES` | Var | Allowed hostnames. `aegis.lmnfrs.org` in production, `*.aegis.lmnfrs.org` in previews, `localhost` in `.dev.vars.example`. |
| `JWT_PRIVATE_JWK` | Secret | Signs and verifies tokens. |
| `RP_NAME`, `RP_ORIGIN` | Var | `otpauth` issuer and link origin. |
| `EMAIL` | Binding | `bindings.sendEmail`, used for all mail. |
| `AUTH_LIMITER` | Binding | Rate limit. |

`/t/*/api/*` is already in `runWorkerFirst`, so these routes reach the Worker.
