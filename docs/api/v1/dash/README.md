# API reference: dash routes (signed-in user)

This document describes the HTTP behavior implemented in `src/worker/dash/index.ts` (signed-in user routes), mounted at `/t/:slug/api/v1/dash` by `src/worker/index.ts`. The session check is `requireSession` in `src/worker/lib/session.ts`. These routes are **not dev-gated**. Examples use the local development origin `http://localhost:5173` and the tenant slug `acme`. Every response is described from the handler code.

The cookie is set by `POST /t/:slug/api/v1/login/verify`. See [login.md](../login/README.md). The email recovery routes that stay public are in [recovery.md](../recover/README.md). Design background: [ADR 0006](../../../adr/0006-email-recovery.md), [ADR 0008](../../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Access | Middleware, in order | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/t/:slug/api/v1/dash/me` | Session cookie | `requireSession` | Read the signed-in user's profile |
| GET | `/t/:slug/api/v1/dash/activity` | Session cookie | `requireSession` | List the user's recorded activity |
| GET | `/t/:slug/api/v1/dash/contact` | Session cookie | `requireSession` | Read the tenant's Contact Us details |
| GET | `/t/:slug/api/v1/dash/passkeys` | Session cookie | `requireSession` | List the user's passkeys |
| PATCH | `/t/:slug/api/v1/dash/passkeys/:id` | Session cookie | `requireSession`, `authRateLimit` | Rename a passkey |
| DELETE | `/t/:slug/api/v1/dash/passkeys/:id` | Session cookie | `requireSession`, `authRateLimit`, `requireStepUp` | Revoke a passkey (never the last one). Needs step-up. |
| GET | `/t/:slug/api/v1/dash/stepup` | Session cookie | `requireSession` | Read whether the step-up window is open |
| POST | `/t/:slug/api/v1/dash/stepup/options` | Session cookie | `requireSession`, `authRateLimit` | Start a step-up |
| POST | `/t/:slug/api/v1/dash/stepup/verify` | Session cookie | `requireSession`, `authRateLimit` | Verify the step-up, open a 5 minute window |
| POST | `/t/:slug/api/v1/dash/passkeys/register/options` | Session cookie | `requireSession`, `authRateLimit`, `requireStepUp` | Get registration options. Needs step-up. |
| POST | `/t/:slug/api/v1/dash/passkeys/register/verify` | Session cookie | `requireSession`, `authRateLimit`, `requireStepUp` | Save the new passkey |
| POST | `/t/:slug/api/v1/dash/totp/enroll` | Session cookie | `requireSession`, `authRateLimit`, `requireStepUp` | Start setup or reset. |
| POST | `/t/:slug/api/v1/dash/totp/confirm` | Session cookie | `requireSession`, `authRateLimit`, `requireStepUp` | Activate the verified authenticator. |
| POST | `/t/:slug/api/v1/dash/email` | Session cookie | `requireSession`, `authRateLimit`, `requireStepUp` | Send a verification link to a new address. Needs step-up. |

`requireSession` runs first for every request under `/dash`, including other methods and unknown paths. Those get the session errors below before any `404`.

The earlier paths `POST /t/:slug/api/v1/totp/enroll`, `POST /t/:slug/api/v1/totp/confirm` and `POST /t/:slug/api/v1/email` are no longer registered. They return the default `404 Not Found`. Those routes took a dashboard Bearer token and are not accepted any more.

## Authentication

The routes use a cookie session. They do not read an `Authorization` header.

| Item | Value |
| --- | --- |
| Name | `__Secure-aegis_session` on https. `aegis_session` on http (local dev). |
| Path | `/t/<slug>`. The browser sends the cookie only to that tenant's paths. |
| Flags | `HttpOnly`, `SameSite=Lax`, `Secure` on https |
| Lifetime | 8 hours from sign-in. The lifetime is absolute and does not slide. |

The examples below use the http name, `aegis_session`.

`requireSession` checks the request in this order:

1. The `:slug` must match `^[a-z0-9-]{1,63}$`. Otherwise `400`.
2. For any method other than `GET` or `HEAD`, the `Content-Type` header must start with `application/json` (case-insensitive). Otherwise `415`. A cross-site HTML form cannot send that type without a CORS preflight, so this is the CSRF guard on top of `SameSite=Lax`. Send the header on every non-GET request, even when the body is empty.
3. The slug must match a tenant. An unknown tenant gets `401`, not `404`.
4. The cookie must hold a token whose row is in `sessions` for this tenant and has not expired. Otherwise `401`. A session from another tenant does not count.

On success it sets `c.var.session` to `{ tenantId, userId, username, role }` for the handler. `role` is `"user"` or `"admin"` and comes from `users.role`. Every error from `requireSession` uses this body and these headers:

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No cookie, unknown tenant, unknown or expired session, or a session for another tenant. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |

Headers on these errors: `Cache-Control: no-store` and `Pragma: no-cache`.

Success responses from `GET /me` and `POST /totp/enroll` also set `Cache-Control: no-store` and `Pragma: no-cache`. Other success and error responses from the handlers do not set these headers.

---

## GET /t/:slug/api/v1/dash/me

Returns the signed-in user's profile. It never returns secrets.

**Request.** No body. Send the cookie.

**Success `200`**

```json
{
  "ok": true,
  "userId": "5abd065b-e8df-47b0-a800-12d131bd9d8f",
  "tenantId": "94ac673a-811c-42bc-8a09-21c3b3ccf48a",
  "tenantName": "Acme",
  "tenantSlug": "acme",
  "tenantDescription": "Acme employee identity",
  "tenantStatus": "active",
  "username": "alice",
  "fullName": "Alice Example",
  "accountStatus": "active",
  "email": "alice@example.com",
  "emailVerified": true,
  "totpEnrolled": true,
  "totpEnrolledAt": 1796659200000,
  "role": "user",
  "lastSession": {
    "createdAt": 1796659200000,
    "serviceName": "Acme Portal",
    "country": "BE",
    "passkeyName": "Work passkey",
    "authenticatorAttachment": "platform"
  }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `userId`, `tenantId` | string | IDs of the authenticated user and tenant. |
| `tenantName`, `tenantSlug` | string | Name and URL slug of the authenticated tenant. |
| `tenantDescription` | string or `null` | Description configured for the tenant. |
| `tenantStatus` | `"active"`, `"inactive"`, or `null` | Configured status shown on the profile. |
| `username` | string | The user's username. |
| `fullName` | string or `null` | Full name configured for the user. |
| `accountStatus` | `"active"` or `"pending_enrollment"` | Enrollment status. Active means the account has a registered passkey. |
| `email` | string or `null` | The stored address. `null` when none is stored. |
| `emailVerified` | boolean | `true` when `email_verified_at` is set. |
| `totpEnrolled` | boolean | `true` when `totp_enrolled_at` is set. |
| `totpEnrolledAt` | number or `null` | `totp_enrolled_at` as Unix milliseconds, `null` when not enrolled. |
| `role` | `"user"` or `"admin"` | The user's role in this tenant, from `users.role`. Any value other than `admin` is returned as `user`. |
| `lastSession` | object or `null` | Most recent recorded session for this user in this tenant. `createdAt` is Unix time in milliseconds. Service name, approximate country code, passkey name, and authenticator attachment may be `null`. |

Operators can set `users.full_name`, `tenants.description`, `tenants.status`, and `credentials.nickname` in D1 when provisioning or updating records. Scope user and passkey updates by tenant and record ID. The migration leaves these fields unset for existing records. Tenant status is profile metadata.

Last Session reads the latest durable sign-in record, including its passkey nickname snapshot and available country and attachment metadata. It shows the most recently authorized OIDC app linked to that sign-in, or AegisID for a direct sign-in. Accounts with no durable history use their newest retained session until their next sign-in.

The role is read from the database on each request, not from the session. A promotion or demotion takes effect on the next request. The user does not need to sign in again. The UI uses this field to decide whether to show admin pages. The server enforces admin access on the admin routes, not this field (see [admin.md](../admin/README.md)).

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `401` | `{"ok": false, "error": "Unauthorized"}` | Any `requireSession` failure, or the user row no longer exists. |
| `500` | `{"ok": false, "error": "Server error"}` | The D1 query throws. The error is logged without the token. |

```sh
curl -sS http://localhost:5173/t/acme/api/v1/dash/me \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json'
```

---

## Activity Log

`GET /t/:slug/api/v1/dash/activity` returns persistent sign-in and OIDC authorization events for the user and tenant in the validated session. History starts when migration `0012` and the updated Worker are in use. Signing out or expiring a session leaves its events intact.

| Query | Behavior |
| --- | --- |
| `page` | Positive integer. Defaults to `1` and clamps to the last matching page, or `1` when empty. |
| `pageSize` | `1`–`100`. Defaults to `10`. |
| `date` | Optional `YYYY-MM-DD` calendar date in UTC. |
| `sort` | `newest` (default) or `oldest`. Event ID breaks timestamp ties. |
| `kind` | Optional event type, such as `sign_in` or `oidc_authorized`. |
| `status` | Optional `success` or `failed`. Only successful events are recorded, so `status=failed` returns no events. The web UI has no status filter. |

The `200` response contains `{ ok: true, events, total, page, pageSize }`. Each event has `id`, `kind`, `createdAt` (Unix milliseconds), and nullable `country`, `passkeyName`, `authenticatorAttachment`, `serviceId` (app UUID), and `serviceName`. Invalid queries return `400`. Responses use `Cache-Control: no-store`.

The events never include `ipAddress` or `userAgent`. Those fields are for admins only, in the [tenant audit log](../admin/README.md#audit-log).

---

## GET /t/:slug/api/v1/dash/contact

Returns the Contact Us details that the tenant admin entered for the signed-in user's tenant. Any signed-in user can read them. Admins change them with [`PUT /admin/contact`](../admin/README.md#put-tslugapiv1admincontact).

**Request.** No body. Send the cookie.

**Success `200`**

```json
{
  "ok": true,
  "contact": {
    "email": "support@example.com",
    "phone": "+32 2 123 45 67",
    "url": "https://example.com/help",
    "note": "Office hours are 9 to 17, Monday to Friday."
  }
}
```

Each field is `null` when it was never set or was cleared. The SPA shows the note as plain text and opens the link with `rel="noopener noreferrer"`. When all four are `null`, the Contact Us page says that the organization has not added contact details yet and asks the user to contact the administrator. Responses use `Cache-Control: no-store` and `Pragma: no-cache`.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `401` | `{"ok": false, "error": "Unauthorized"}` | `requireSession` failure. |
| `500` | `{"ok": false, "error": "Server error"}` | The D1 query throws. The error is logged on the server and not returned. |

```sh
curl -sS http://localhost:5173/t/acme/api/v1/dash/contact \
  -H 'Cookie: aegis_session=<value>'
```

---

## Passkey routes

Design and trade-offs: [ADR 0009](../../../adr/0009-passkey-management.md). All responses set `Cache-Control: no-store`. Errors use `{"ok": false, "error": "<message>"}`. Every query is scoped to the session's tenant and user.

**GET /passkeys** returns `{"ok": true, "passkeys": [{"id", "nickname", "transports", "createdAt", "lastUsedAt"}]}`, newest first. `nickname` and `lastUsedAt` may be `null`. `transports` is an array of strings, empty when unknown. Times are Unix milliseconds.

**PATCH /passkeys/:id** takes `{"nickname": "<1-64 chars>"}` and returns `{"ok": true, "nickname"}`. `400` for an invalid nickname, `404` when the id is not this user's.

**DELETE /passkeys/:id** returns `{"ok": true}`. `404` when the id is not this user's. `409` `Cannot remove your only passkey` when it is the last one.

**Adding a passkey** takes four calls and needs an open step-up window (see Step-up below):

1. and 2. `POST /stepup/options` and `POST /stepup/verify`.
3. `POST /passkeys/register/options` (empty JSON body) returns `{"ok": true, "challengeId", "options"}`: registration options. `options.user.name` and `options.user.displayName` are both `<username> (<tenant name>)`, so the browser's passkey list can tell same-named accounts in different tenants apart (ADR 0014). The label is not read back. `403` `Confirm with an existing passkey first` when the window is closed.
4. `POST /passkeys/register/verify` takes `{"challengeId", "nickname", "response"}` with the registration response. It returns `{"ok": true, "passkey": {...}}` in the list item shape. `403` when the window is closed. `400` for a bad nickname, challenge or attestation. `409` `Passkey already registered` for a duplicate credential.

One window can cover several adds. Challenges expire after 5 minutes and are single use. Any route can return `429` `Too many requests` and `500` `Server error`.

---

## Step-up

Sensitive routes need a recent proof that the user holds one of their own passkeys. The proof is a 5 minute window stored on the session (`sessions.stepup_until`), not a token the browser holds. Routes marked "Needs step-up" in the table above return `403` `{"ok": false, "error": "Confirm with an existing passkey first"}` while it is closed. Full reference, the protected routes and the SPA screen: [stepup.md](stepup.md). See also [ADR 0009](../../../adr/0009-passkey-management.md).

**GET /stepup** returns `{"ok": true, "open": true, "expiresAt"}` while the window is open, otherwise `{"ok": true, "open": false}`. It lets a page choose between acting and sending the user to the confirm screen. The sensitive routes enforce the window themselves.

**POST /stepup/options** (empty JSON body) returns `{"ok": true, "challengeId", "options"}`: WebAuthn authentication options limited to the user's credentials.

**POST /stepup/verify** takes `{"challengeId", "response"}` with the authentication response. It returns `{"ok": true, "expiresAt"}` (Unix milliseconds). `400` for a missing, unknown, expired or used challenge. `403` when the assertion does not verify or its credential is not the user's. Challenges expire after 5 minutes and are single use. Both routes can return `429` and `500`.

---

## POST /t/:slug/api/v1/dash/totp/enroll

Starts first-time setup or replacement for the signed-in user. Migration `0007_pending_totp.sql` adds `pending_totp` for the encrypted secret and attempt metadata. Any active authenticator remains active until confirmation succeeds.

**Request.** No body is read. The `Content-Type: application/json` header is still required.

**Success `200`**

```json
{
  "ok": true,
  "attemptId": "<attempt ID>",
  "otpauth": "otpauth://totp/<issuer>:<username>?secret=<BASE32>&issuer=<issuer>&algorithm=SHA1&digits=6&period=30",
  "secret": "<base32 secret>"
}
```

- `otpauth` has the issuer `RP_NAME` and the account name set to the username. It uses SHA1, 6 digits and a 30 second period.
- `secret` is the same secret in base32. The response carries the plaintext secret, so it is sent with `Cache-Control: no-store`.
- Each start replaces the previous pending attempt for the user in this tenant. The attempt belongs to the initiating session and expires after at most five minutes. Confirmation requires an open step-up window.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `401` | `{"ok": false, "error": "Unauthorized"}` | `requireSession` failure. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | Step-up is closed. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit (`Retry-After: 60`). |
| `500` | `{"ok": false, "error": "Server error"}` | Unexpected exception. The error is logged on the server and not returned. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/dash/totp/enroll \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json'
```

---

## POST /t/:slug/api/v1/dash/totp/confirm

Activates the exact pending TOTP secret after verifying a code from the authenticator app.

**Request body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `attemptId` | string | Yes | The current attempt ID returned by enroll. |
| `code` | string | Yes | The current 6-digit code. The code is checked for the previous, current and next 30 second step. |

**Success `200`**

```json
{ "ok": true, "enrolledAt": 1796659200000 }
```

In one transaction, the server activates the verified secret, sets `totp_enrolled_at` in Unix milliseconds, stores the accepted step in `totp_last_step`, and consumes the attempt. Recovery rejects that step and any earlier one.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | Error JSON | The request is invalid or the code does not match. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | `requireSession` failure. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | Step-up is closed. |
| `409` | Error JSON | The attempt expired, was replaced or consumed, or belongs to another session. Start again. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Unexpected exception. The error is logged on the server and not returned. |

There is no attempt counter on this route beyond the rate limit.

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/dash/totp/confirm \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"attemptId":"<attempt ID>","code":"<six digits>"}'
```

---

## POST /t/:slug/api/v1/dash/email

Sends a verification link to a new address. `users.email` does not change here. It changes only when the link is used at `POST /t/:slug/api/v1/email/verify` (see [recovery.md](../recover/README.md#post-tslugapiv1emailverify)).

**Request body**

| Field | Type | Required | Validation |
| --- | --- | --- | --- |
| `email` | string | Yes | See [Email address rules](../recover/README.md#email-address-rules) |

**Processing order.** The email is validated first. Then the link origin is checked. Then the address is checked against other users in the tenant.

**Success `200`**

```json
{ "ok": true }
```

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "A valid email is required"}` | Email missing or invalid. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | `requireSession` failure. |
| `409` | `{"ok": false, "error": "This email cannot be used"}` | Another user in the tenant already has this address. The message is generic on purpose. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Unexpected exception. The error is logged on the server and not returned. |
| `503` | `{"ok": false, "error": "Email links are unavailable for this origin"}` | The link origin is an unresolved wildcard (`RP_ORIGIN` contains `*`). No mail is sent. |

**Side effects.** Creates a `verify_email` token bound to the user and the address. It is valid for 15 minutes. It sends the mail "Verify your email" with the link `<origin>/t/<slug>/verify-email#token=<token>`. The duplicate check looks only at `users.email`, so several links can be outstanding at once.

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/dash/email \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com"}'
```

---

## Setup order for a new user

1. Sign in with a passkey at `/t/acme/login`, or call `POST /t/acme/api/v1/login/verify` (see [login.md](../login/README.md)). The cookie is set.
2. `POST /dash/email` with the address. The mail carries a link with a token. `POST /email/verify` with that token completes the change (see [recovery.md](../recover/README.md)).
3. `POST /dash/totp/enroll`, then add the `otpauth` or `secret` to an authenticator app.
4. `POST /dash/totp/confirm` with the attempt ID and a current code.

After step 4, `GET /dash/me` returns `"emailVerified": true` and `"totpEnrolled": true`, and the account can use recovery.
