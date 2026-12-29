# API reference: login routes (passkey sign-in)

This document describes the HTTP behavior implemented in `src/worker/login/index.ts` (passkey sign-in), mounted at `/t/:slug/api/v1/login` by `src/worker/index.ts`. The cookie is written and cleared by `src/worker/lib/session.ts`. These routes are **not dev-gated**. Examples use the local development origin `http://localhost:5173` and the tenant slug `acme`. Every response is described from the handler code. No other behavior is documented.

Sign-in sets a server-side session cookie. No token is returned in the body. The signed-in routes that use the cookie are in [dash.md](../dash/README.md). Design background: [ADR 0008](../../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Gate | Auth | Middleware | Purpose |
| --- | --- | --- | --- | --- | --- |
| POST | `/t/:slug/api/v1/login/options` | Always on | None | `authRateLimit` | Start a passkey sign-in challenge |
| POST | `/t/:slug/api/v1/login/verify` | Always on | Passkey assertion | `authRateLimit` | Check the assertion, create a session and set the cookie |
| POST | `/t/:slug/api/v1/login/logout` | Always on | Cookie, optional | None | Delete the session and clear the cookie |

None of these routes runs `requireTurnstile`. Other methods on these paths are not registered and get the default `404 Not Found` plain-text response.

## Authentication

- `options` and `verify` have no session check. `verify` is the step that creates the session.
- `logout` does not require a session. It acts on the cookie if one is sent. It returns `ok` either way.
- No route here requires `Content-Type: application/json`. The JSON check in `requireSession` applies only to the [dash routes](../dash/README.md).

## Rate limiting

`options`, `verify` and `logout` are not all limited the same way:

- `options` and `verify` run `authRateLimit`: 10 requests per 60 seconds, keyed by tenant slug and `cf-connecting-ip`. Exceeded: `429` with `Retry-After: 60` and body `{"ok": false, "error": "Too many requests"}`. The limiter fails open if its binding throws. See [ADR 0005](../../../adr/0005-rate-limiting.md). A request that later fails is still counted.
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
