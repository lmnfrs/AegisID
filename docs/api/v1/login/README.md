# API reference: login routes (passkey sign-in)

This document describes the HTTP behavior implemented in two modules:

- `src/worker/login/index.ts` (passkey sign-in for one tenant), mounted at `/t/:slug/api/v1/login` by `src/worker/index.ts`.
- `src/worker/login/neutral.ts` (tenant-neutral passkey sign-in), mounted at `/api/v1/login` outside `/t/:slug`. See [Tenant-neutral sign-in](#tenant-neutral-sign-in).

The checks that both routes share are in `src/worker/login/shared.ts`. The cookie is written and cleared by `src/worker/lib/session.ts`. These routes are **not dev-gated**. Examples use the local development origin `http://localhost:5173` and the tenant slug `acme`. Every response is described from the handler code. No other behavior is documented.

Sign-in sets a server-side session cookie. No token is returned in the body. The signed-in routes that use the cookie are in [dash.md](../dash/README.md). Design background: [ADR 0008](../../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Gate | Auth | Middleware | Purpose |
| --- | --- | --- | --- | --- | --- |
| POST | `/t/:slug/api/v1/login/options` | Always on | None | `authRateLimit` | Start a passkey sign-in challenge |
| POST | `/t/:slug/api/v1/login/verify` | Always on | Passkey assertion | `authRateLimit` | Check the assertion, create a session and set the cookie |
| POST | `/t/:slug/api/v1/login/logout` | Always on | Cookie, optional | None | Delete the session and clear the cookie |
| POST | `/api/v1/login/options` | Always on | None | `authRateLimit` | Start a tenant-neutral sign-in challenge |
| POST | `/api/v1/login/verify` | Always on | Passkey assertion | `authRateLimit` | Find the tenant from the passkey, check the assertion, create a session and set that tenant's cookie |

None of these routes runs `requireTurnstile`, including the tenant-neutral routes. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Authentication

- `options` and `verify` have no session check. `verify` is the step that creates the session.
- The tenant-neutral `options` and `verify` have no session check either.
- `logout` does not require a session. It acts on the cookie if one is sent. It returns `ok` either way.
- `verify` on both routes requires `Content-Type: application/json` and answers `415` otherwise. `options` and `logout` do not check the header. The JSON check in `requireSession` applies only to the [dash routes](../dash/README.md).
- Every response from `options`, `verify` and `logout` has `Cache-Control: no-store`.

## Rate limiting

`options`, `verify` and `logout` are not all limited the same way:

- `options` and `verify` run `authRateLimit`: 10 requests per 60 seconds, keyed by tenant slug and `cf-connecting-ip`. Exceeded: `429` with `Retry-After: 60` and body `{"ok": false, "error": "Too many requests"}`. The limiter fails open if its binding throws. See [ADR 0005](../../../adr/0005-rate-limiting.md). A request that later fails is still counted.
- The tenant-neutral `options` and `verify` also run `authRateLimit`, but the key is the client IP alone, because they have no tenant slug. All tenants share the same 10 requests per 60 seconds, so a network that many people share reaches the limit sooner. The `429` answer is the same as above.
- `logout` has no rate limit.

---

## POST /t/:slug/api/v1/login/options

Starts a sign-in. It creates a WebAuthn challenge and returns the request options for the browser.

**Request body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `username` | string | No | If present and not an empty string, it is trimmed and must be 1 to 64 characters. A missing, `null` or empty value starts a discoverable-credential sign-in. |

**Processing order.** The slug is checked. Then `username` is checked. Then the tenant is looked up.

**Success `200`** (abridged)

```json
{
  "challengeId": "<challenge id>",
  "options": { "challenge": "...", "rpId": "localhost", "userVerification": "required", "allowCredentials": [] }
}
```

- The success body has no `ok` field. It is `{ challengeId, options }`.
- `options` is the WebAuthn request options object from `@simplewebauthn/server`. `userVerification` is `required`. `rpId` is `RP_ID`.
- If the username matches a user, `allowCredentials` lists that user's credential IDs and the challenge is bound to that user. If there is no username, or the username is unknown, `allowCredentials` is empty and the challenge is not bound to any user.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails `^[a-z0-9-]{1,63}$`. |
| `400` | `{"ok": false, "error": "username must be 1-64 characters"}` | `username` is not a string, is blank after trimming, or is longer than 64 characters. |
| `404` | `{"ok": false, "error": "Unknown tenant"}` | No tenant has this slug. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Sign-in failed"}` | Unexpected exception. The error is logged and not returned. |

Because `allowCredentials` differs between a known username and an unknown one, the response can show whether a username has passkeys.

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/login/options \
  -H 'Content-Type: application/json' \
  -d '{"username":"alice"}'
```

---

## POST /t/:slug/api/v1/login/verify

Checks the passkey assertion from the browser. On success it creates a session and sets the session cookie.

**Request body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `challengeId` | string | Yes | The `challengeId` from `options`. |
| `response` | object | Yes | The WebAuthn authentication response JSON from the browser. |

**Processing order**

1. The slug is checked.
2. `response` must be an object.
3. The tenant is looked up.
4. The challenge is taken. The row is deleted before any check. It must belong to this tenant, be a `login` challenge and not be expired.
5. `response.id` must match a credential in this tenant.
6. If the challenge was bound to a user, the credential must belong to that user.
7. If `response.response.userHandle` is present, it must match the credential's user handle.
8. The WebAuthn assertion is verified against `RP_ORIGIN`, `RP_ID`, and the challenge. User verification is required.
9. The credential's counter and `last_used_at` are updated.
10. A session row is created and the cookie is set.

A challenge is single use. It is used up even when a later check fails.

**Success `200`**

```json
{ "ok": true, "username": "alice" }
```

The response sets the session cookie (see [Session cookie](#session-cookie)). No token is in the body.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "response is required"}` | `response` is missing or not an object. |
| `400` | `{"ok": false, "error": "Unknown, expired or already used challenge"}` | Challenge missing, expired, used, from another tenant, or not a login challenge. |
| `400` | `{"ok": false, "error": "Unknown credential"}` | `response.id` is not a credential in this tenant. |
| `400` | `{"ok": false, "error": "Credential does not belong to this username"}` | The challenge was bound to a different user. |
| `400` | `{"ok": false, "error": "User handle does not match credential"}` | `userHandle` does not match the credential's user. |
| `400` | `{"ok": false, "error": "Authentication not verified"}` | The WebAuthn check returned `verified: false`. |
| `403` | `{"ok": false, "code": "ACCOUNT_DISABLED", "error": "This account has been disabled. Contact your administrator."}` | The assertion is valid, but `users.status` is `suspended`. No session is created and no cookie is set. Only reached after a valid assertion. See [admin status route](../admin/README.md#post-tslugapiv1adminusersstatus). |
| `404` | `{"ok": false, "error": "Unknown tenant"}` | No tenant has this slug. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | The request is not sent as JSON. This stops another website from signing a visitor in to an account it controls. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Sign-in failed"}` | Unexpected exception, including a WebAuthn library error. The error is logged and not returned. |

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/login/verify \
  -H 'Content-Type: application/json' \
  -d '{"challengeId":"<challenge id>","response":{ ... }}'
```

A successful response includes a `Set-Cookie` header such as `aegis_session=<value>; Max-Age=28800; Path=/t/acme; HttpOnly; SameSite=Lax`.

---

## POST /t/:slug/api/v1/login/logout

Ends the session for this tenant.

**Request.** No body is read. The cookie is optional.

**Success `200`**

```json
{ "ok": true }
```

What it does:

- If the request has this tenant's session cookie, the matching `sessions` row is deleted.
- It clears the cookie for this tenant. The cookie is sent with `Path=/t/<slug>` and an expired date.
- It also clears the old origin-wide cookie with `Path=/` (see [Session cookie](#session-cookie)).
- With no cookie, it still returns `{"ok": true}`.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `404` | `{"ok": false, "error": "Unknown tenant"}` | No tenant has this slug. |

```sh
curl -i -X POST http://localhost:5173/t/acme/api/v1/login/logout \
  -H 'Cookie: aegis_session=<value>'
```

---

## Tenant-neutral sign-in

`POST /api/v1/login/options` and `POST /api/v1/login/verify` sign a user in without a tenant or a username. The passkey decides the tenant. They are the routes behind the SPA page `/login`. Design: [ADR 0014](../../../adr/0014-tenant-neutral-sign-in.md). Sign-out is still the tenant route `POST /t/:slug/api/v1/login/logout`.

- The request never names a tenant. The account is found by the credential ID **and** the user handle together, never by the credential ID alone. A credential ID is unique only inside one tenant. The user handle is random and made by the server.
- Challenges for these routes are stored in `login_challenges` (migration `0019_login_challenges.sql`), not in `webauthn_challenges`. A challenge from one route is refused by the other.
- Every refused sign-in has the same `400` answer, except a suspended account after a valid assertion, which gets `403 ACCOUNT_DISABLED`. The `403` does not name the tenant.
- A successful sign-in creates an ordinary session for the one tenant that owns the passkey. It sets that tenant's cookie (see [Session cookie](#session-cookie)).
- Every response from both routes has `Cache-Control: no-store`.
- `verify` requires `Content-Type: application/json` and answers `415` otherwise. `options` does not check the header.

### POST /api/v1/login/options

Starts a tenant-neutral sign-in. It reads no input, so any request body is ignored. It creates a challenge with an empty `allowCredentials`, so the browser may offer any passkey for `RP_ID`.

**Request.** No body.

**Success `200`**

```json
{
  "challengeId": "<challenge id>",
  "options": { "challenge": "...", "rpId": "localhost", "userVerification": "required", "allowCredentials": [] }
}
```

- The success body has no `ok` field. It is `{ challengeId, options }`.
- `allowCredentials` is always empty and `userVerification` is always `required`. The response does not depend on any input, so it reveals nothing about accounts or tenants.
- The challenge lasts 5 minutes and is single use. Expired rows in `login_challenges` are deleted when a new one is saved.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit, with `Retry-After: 60`. |
| `500` | `{"ok": false, "error": "Sign-in failed"}` | Unexpected exception, such as a D1 error. The error is logged and not returned. |

```sh
curl -sS -X POST http://localhost:5173/api/v1/login/options
```

### POST /api/v1/login/verify

Checks the passkey assertion from the browser. The passkey names the tenant. On success it creates a session for that tenant and sets its cookie.

**Request body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `challengeId` | string | Yes | Letters, digits, `-` or `_`, at most 64 characters. The `challengeId` from `options`. |
| `response` | object | Yes | The WebAuthn authentication response JSON from the browser. `response.id` must be base64url, at most 1364 characters. `response.response.userHandle` must be base64url, at most 86 characters, and must decode. |

The body may be at most 16 KiB. A larger body gets the same generic `400` as any other refusal. A body that is not a JSON object is treated as empty and fails the checks.

**Processing order**

1. `authRateLimit` runs first. A request over the limit gets `429`, even if its body is invalid. A request that is not JSON then gets `415`.
2. The body is read and size-limited. Missing or malformed fields return `400`.
3. The challenge is taken from `login_challenges`. The row is deleted before any other check, so it is used up even when a later check fails. It must exist and must not be expired.
4. The lookup finds the credential whose ID matches **and** whose user has the presented user handle, across all tenants. Exactly one row must match. Zero, or more than one, returns `400`.
5. The tenant slug on that row must match the slug pattern. Otherwise the answer is `400`.
6. The presented user handle must match the stored one. The WebAuthn assertion is verified against `RP_ORIGIN`, `RP_ID` and the challenge. User verification is required.
7. If the user is suspended, the answer is `403`. The counter is not updated.
8. The counter and `last_used_at` are updated. A session row is created for the tenant and user, and the cookie is set. If the user is no longer active when the session row is written, the answer is `403`.

**Success `200`**

```json
{ "ok": true, "slug": "acme", "username": "alice" }
```

The response sets the session cookie with `Path=/t/acme`. `slug` tells the caller which tenant it signed in to, so the SPA can open that tenant's portal. No token is in the body.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Sign-in failed"}` | Every other refusal, with the same body. This covers a malformed or oversized body, missing or invalid fields, an unknown, expired or used challenge (including a tenant challenge), no matching passkey or more than one, a user handle that does not match, a bad signature, and `verified: false`. |
| `403` | `{"ok": false, "code": "ACCOUNT_DISABLED", "error": "This account has been disabled. Contact your administrator."}` | A valid assertion from a suspended account. No session is created and no cookie is set. It is also returned if the suspension lands before the session row is written. It does not name the tenant. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | The request is not sent as JSON. This stops another website from signing a visitor in to an account it controls. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit, with `Retry-After: 60`. |
| `500` | `{"ok": false, "error": "Sign-in failed"}` | Unexpected exception, such as a D1 error. A WebAuthn library error is a refusal and gets `400`. The error is logged and not returned. |

```sh
curl -i -X POST http://localhost:5173/api/v1/login/verify \
  -H 'Content-Type: application/json' \
  -d '{"challengeId":"<challenge id>","response":{ ... }}'
```

The `response` placeholder must be the JSON that the browser's `navigator.credentials.get()` call produces for the `options` above, so this example cannot succeed as written.

---

## Session cookie

| Attribute | Value |
| --- | --- |
| Name | `__Secure-aegis_session` on https. `aegis_session` on http (local dev). |
| Value | A random token. Only its SHA-256 is stored, in `sessions.id_hash`. |
| `Path` | `/t/<slug>` |
| `Max-Age` | `28800` (8 hours). The server-side expiry is also 8 hours after creation and does not slide. |
| `HttpOnly` | Set |
| `SameSite` | `Lax` |
| `Secure` | Set on https. Not set on http. |

The cookie name `__Host-aegis_session` is not used any more. It requires `Path=/`, and one tenant's cookie would replace another's (see [ADR 0008](../../../adr/0008-pkce-and-sessions.md)).

**Per tenant.** Each tenant has its own cookie path, so the browser can hold one session per tenant at the same time. A sign-in to tenant B does not change tenant A's cookie. Logout from tenant A clears only tenant A's cookie. The browser sends a cookie only to paths under its `Path`, so one tenant's cookie is never sent to another tenant's routes. The server also checks `tenant_id` on every session lookup.

**Old cookies.** Sign-in and logout also clear the previous origin-wide cookie (`__Host-aegis_session` on https, `aegis_session` on http, both with `Path=/`). This stops an old cookie from shadowing the new one.

## Related routes

- An OIDC `authorize` request with no session redirects to `/t/<slug>/login?return=...`. See [oidc.md](../oidc/README.md).
- Signed-in routes that read this cookie are in [dash.md](../dash/README.md).
- The SPA page `/login` uses the tenant-neutral routes above. Apps keep using the tenant's own sign-in page; the neutral routes never return to an app ([ADR 0014](../../../adr/0014-tenant-neutral-sign-in.md)).
