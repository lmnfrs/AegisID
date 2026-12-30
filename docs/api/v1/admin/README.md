# API reference: admin routes (tenant admin role)

The admin router is mounted at `/t/:slug/api/v1/admin`. It applies `requireSession` and `requireAdmin` from `src/worker/lib/session.ts`. Examples use the local development origin `http://localhost:5173` and the tenant slug `acme`.

The cookie session is set by `POST /t/:slug/api/v1/login/verify`. See [login.md](../login/README.md). The signed-in user routes are in [dash.md](../dash/README.md). Design background: [ADR 0008](../../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Access | Middleware, in order | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/t/:slug/api/v1/admin/ping` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | Placeholder that proves the admin guard |
| GET | `/t/:slug/api/v1/admin/users` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | List and filter tenant users |
| POST | `/t/:slug/api/v1/admin/users` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp` | Create a user |
| POST | `/t/:slug/api/v1/admin/users/:id/invitation` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp` | Issue or reissue an enrollment invitation |
| POST | `/t/:slug/api/v1/admin/users/invitations` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp` | Issue enrollment invitations to 1 to 50 users and email each link |
| POST | `/t/:slug/api/v1/admin/users/:id/recovery` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp` | Issue an assisted recovery and email the link |
| GET | `/t/:slug/api/v1/admin/recoveries` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | List assisted recoveries and their status |
| POST | `/t/:slug/api/v1/admin/recoveries/:id/cancel` | Session cookie and `admin` role | `requireSession`, `requireAdmin`, `authRateLimit` | Cancel an assisted recovery that has not finished |
| GET | `/t/:slug/api/v1/admin/recovery-requests` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | List open assisted recovery requests, oldest first |
| POST | `/t/:slug/api/v1/admin/recovery-requests/:id/dismiss` | Session cookie and `admin` role | `requireSession`, `requireAdmin`, `authRateLimit` | Close an open assisted recovery request without issuing a link |
| POST | `/t/:slug/api/v1/admin/users/status` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp` | Suspend or reactivate 1 to 50 users |
| POST | `/t/:slug/api/v1/admin/users/:id/role` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp` | Grant or revoke the admin role |
| GET | `/t/:slug/api/v1/admin/audit` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | List tenant audit events |
| GET | `/t/:slug/api/v1/admin/services` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | List and filter registered OIDC apps |
| POST | `/t/:slug/api/v1/admin/services` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `bodyLimit`, `authRateLimit`, `requireStepUp` | Register a public OIDC app |
| PATCH | `/t/:slug/api/v1/admin/services/:clientUuid` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `bodyLimit`, `authRateLimit`, `requireStepUp` | Change an app's name, redirect URI, scopes or status |
| POST | `/t/:slug/api/v1/admin/services/status` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `bodyLimit`, `authRateLimit`, `requireStepUp` | Disable or enable 1 to 50 apps |
| PUT | `/t/:slug/api/v1/admin/contact` | Session cookie, `admin` role and step-up | `requireSession`, `requireAdmin`, `bodyLimit`, `authRateLimit`, `requireStepUp` | Replace the tenant's Contact Us details |

Every route in the `admin` router runs `requireSession`, then `requireAdmin`, before routing. This applies to other methods and unknown paths too. See [Guard order](#guard-order).

---

## Authentication

The routes use the same cookie session as the dash routes. They do not read an `Authorization` header.

| Item | Value |
| --- | --- |
| Name | `__Secure-aegis_session` on https. `aegis_session` on http (local dev). |
| Path | `/t/<slug>`. The browser sends the cookie only to that tenant's paths. |
| Flags | `HttpOnly`, `SameSite=Lax`, `Secure` on https |
| Lifetime | 8 hours from sign-in. The lifetime is absolute and does not slide. |

The examples below use the http name, `aegis_session`.

A session cookie for one tenant does not grant access to another tenant's admin routes. Roles are per tenant, because a `users` row belongs to one tenant.

### Role

The role is the `users.role` column, added by `migrations/0004_user_role.sql`:

- Values: `user` or `admin`. The default is `user`. The column has a `CHECK` constraint on these two values.
- The role is read on every request. `getSession` in `src/worker/lib/session.ts` selects `u.role` in the same query that checks the session. Any value other than `admin` is treated as `user`.
- A role change takes effect on the next request. The user does not need to sign in again.

### Guard order

`admin.use("*", requireSession, requireAdmin)` runs in this order for every request under `/admin`:

1. `requireSession` checks the slug. It returns `400` if the slug does not match `^[a-z0-9-]{1,63}$`.
2. For any method other than `GET` or `HEAD`, `requireSession` checks `Content-Type`. It returns `415` unless the header starts with `application/json` (case-insensitive).
3. The slug must match a tenant. An unknown tenant gets `401`.
4. The cookie must hold a token whose row is in `sessions` for this tenant and has not expired. Otherwise `401`.
5. `requireAdmin` checks `c.var.session.role`. Any role other than `admin` gets `403`.

Because the guard runs before routing, an unknown path under `/admin` returns `401` with no session and `403` for a signed-in non-admin. Only an admin reaches the router's own matching. An admin who requests an unknown path gets the default `404 Not Found`.

### Errors

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No cookie, unknown tenant, unknown or expired session, or a session for another tenant. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Valid session, but `users.role` is not `admin`. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |

Every error from `requireSession` and `requireAdmin` sends `Cache-Control: no-store` and `Pragma: no-cache`.

---

## GET /t/:slug/api/v1/admin/ping

Checks admin access and returns the caller's role.

**Request.** No body. Send the cookie.

**Success `200`**

```json
{ "ok": true, "role": "admin" }
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ok` | boolean | Always `true` on success. |
| `role` | string | Always `"admin"` on success, because `requireAdmin` rejects other roles before the handler runs. |

The success response sends `Cache-Control: no-store` and `Pragma: no-cache`.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | `requireSession` failure. |
| `403` | `{"ok": false, "error": "Forbidden"}` | The session user is not an admin in this tenant. |

`415` does not apply to this route, because it is a GET.

```sh
curl -sS http://localhost:5173/t/acme/api/v1/admin/ping \
  -H 'Cookie: aegis_session=<value>'
```

---

## GET /t/:slug/api/v1/admin/users

Returns one page of users for the tenant in the URL. Query parameters are optional:

| Parameter | Default | Accepted values and behavior |
| --- | --- | --- |
| `page` | `1` | Positive safe integer. Response clamps it to last page, or `1` when there are no matches. |
| `pageSize` | `10` | Integer from `1` through `100`. |
| `q` | empty | Trimmed substring search across display name (trimmed `full_name`, falling back to `username`), email, and ID. Matching is case-insensitive for ASCII characters. |
| `date` | empty | Exact `YYYY-MM-DD` calendar date; filters `created_at` to that UTC day, inclusive at midnight and exclusive at next midnight. |
| `role` | empty | `admin` or `user`. |
| `status` | empty | Effective status: `active`, `pending_enrollment`, or `disabled`. `disabled` means stored `suspended`; `active` means stored `active` and at least one passkey; `pending_enrollment` means stored `active` and no passkey. |

Invalid query values return `400` with `{"ok":false,"error":"Invalid users query"}`. Search uses literal substrings: punctuation and `%`/`_` have no wildcard meaning. `total` counts rows after all supplied filters. `activeAdminCount` always counts the whole tenant's active admin users who have at least one passkey; it is independent of search, date, role, and status filters. Results sort by `created_at` descending, then `id` ascending. Returned `status` is the stored value (`active` or `suspended`), even when filtering by effective status.

**Success `200`**

```json
{
  "ok": true,
  "total": 1,
  "activeAdminCount": 1,
  "page": 1,
  "pageSize": 10,
  "users": [
    {
      "id": "user-uuid",
      "username": "alice",
      "fullName": null,
      "email": "alice@example.com",
      "emailVerified": true,
      "role": "user",
      "status": "active",
      "createdAt": 1735689600000,
      "totpEnabled": false,
      "passkeyCount": 1,
      "lastLoginAt": 1735776000000
    }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ok` | `true` | Successful response. |
| `total` | integer | Number of matching users across all pages. |
| `activeAdminCount` | integer | Whole-tenant count of active admins with at least one passkey. |
| `page` | integer | Effective page after clamping to available pages. |
| `pageSize` | integer | Requested page size. |
| `users` | array | Users on effective page, possibly empty. |
| `users[].id` | string | User UUID. |
| `users[].username` | string | Username. |
| `users[].fullName` | string or `null` | Stored full name. |
| `users[].email` | string or `null` | Email address. |
| `users[].emailVerified` | boolean | `true` when `users.email_verified_at` is not null. |
| `users[].role` | `admin` or `user` | Tenant role. |
| `users[].status` | `active` or `suspended` | Raw stored status, not derived enrollment status. |
| `users[].createdAt` | integer | Creation time in Unix milliseconds. |
| `users[].totpEnabled` | boolean | Whether `totp_enrolled_at` is non-null. |
| `users[].passkeyCount` | integer | Number of credentials for user. |
| `users[].lastLoginAt` | integer or `null` | Latest session creation time in Unix milliseconds, or null if no session exists. |

Success and handler errors send `Cache-Control: no-store` and `Pragma: no-cache`. Database failures are logged server-side and return `500` with `{"ok":false,"error":"Server error"}`.

```sh
curl -sS 'http://localhost:5173/t/acme/api/v1/admin/users?page=1&pageSize=10&q=alice&date=2025-01-01&role=user&status=active' \
  -H 'Cookie: aegis_session=<value>'
```

---

## POST /t/:slug/api/v1/admin/users

Creates a user with no passkey. The user appears as `pending_enrollment` until they complete an invitation. The email is stored unverified. Design: [ADR 0010](../../../adr/0010-enrollment-invitations.md).

| Field | Type | Validation |
| --- | --- | --- |
| `username` | string | 1-64 characters after trimming, no control characters. Unique in the tenant. |
| `fullName` | string | 1-120 characters after trimming, no control characters. |
| `email` | string | See [Email address rules](../recover/README.md#email-address-rules). Unique in the tenant. |
| `role` | string | `user` or `admin`. |

| Status | Body | Condition |
| --- | --- | --- |
| `201` | `{"ok": true, "user": {"id", "username", "fullName", "email", "role", "createdAt"}}` | Created. Records `user_created` in the same batch. |
| `400` | `{"ok": false, "error": "<field message>"}` | A field is invalid. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `409` | `Username already exists` or `Email already exists` | Duplicate in this tenant. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |

## POST /t/:slug/api/v1/admin/users/:id/invitation

Emails the user a link `<origin>/t/<slug>/enroll#token=<token>`, valid for 24 hours. Send `{}` as the body. Calling it again replaces the invitation, so only the newest link is valid. The raw token is never returned, stored or logged.

The token is accepted by [`POST /enroll/start`](../enroll/README.md#post-enrollstart).

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true, "expiresAt": <ms epoch>}` | Invitation stored and email accepted for sending. |
| `403` / `429` | as above | Step-up window closed / rate limit. |
| `404` | `Unknown user` | No such user in this tenant. |
| `409` | `This user cannot be invited` | The user is suspended, already has a passkey, or has no email. |
| `502` | `The invitation email could not be sent. Try again.` | Mail failed. The new invitation has already replaced the old one. |
| `503` | `Email links are unavailable for this origin` | `RP_ORIGIN` does not resolve to one origin. |

`user_invited` is recorded when the invitation is stored, even if the email then fails.

---

## POST /t/:slug/api/v1/admin/users/invitations

Emails each listed user their own enrollment link, valid for 24 hours. A new link replaces any earlier link for that user, so only the newest one works. Design: [ADR 0010](../../../adr/0010-enrollment-invitations.md).

Guards run in this order: `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp`. The route needs an open [step-up](../dash/stepup.md) window.

| Field | Type | Validation |
| --- | --- | --- |
| `userIds` | array of strings | 1 to 50 distinct user IDs. |

- If any ID is not a user of this tenant, the response is `404` and nothing changes. No email is sent.
- Users who are suspended, have no email or already have a passkey are skipped. They get no email, no invitation and no event.
- Each other user gets a `user_invited` event, recorded when the invitation is stored, even if the email then fails.
- All invitations are stored in one batch. Emails then go out 5 at a time. One failed email does not stop the others.
- A user in `failed` keeps the new invitation. Sending again replaces it.
- `sent`, `failed` and `skipped` list the IDs in the order of the request. Each ID appears in one list only.
- A `200` with an empty `sent` list is possible when every email fails.
- Links and tokens are never returned or logged.

**Success `200`**

```json
{ "ok": true, "sent": ["<user-id-1>"], "failed": ["<user-id-2>"], "skipped": ["<user-id-3>"], "expiresAt": 1767312000000 }
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Provide 1-50 distinct user IDs"}` | `userIds` is missing, not an array, empty, longer than 50, or has repeats. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `404` | `{"ok": false, "error": "Unknown user"}` | Any ID is not a user of this tenant. Nothing changes. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. No email is sent. |
| `503` | `{"ok": false, "error": "Email links are unavailable for this origin"}` | `RP_ORIGIN` does not resolve to one origin. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/users/invitations \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"userIds":["<user-id-1>","<user-id-2>"]}'
```

---

## POST /t/:slug/api/v1/admin/users/:id/recovery

Starts an assisted recovery ([ADR 0011](../../../adr/0011-assisted-recovery.md)). The server emails a link to the user's verified address. The link is `<origin>/t/<slug>/recovery#assist=<token>`. It works once, within 15 minutes, and the user exchanges it at [`POST /recover/assisted`](../recover/README.md#post-tslugapiv1recoverassisted). The email says that using the link replaces all passkeys and the authenticator app. The token is never returned or logged, so the admin cannot use the link. Send `{}` as the body.

Guards run in this order: `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp`. Issuing needs an open [step-up](../dash/stepup.md) window.

Only an active user in this tenant, with a verified email and at least one passkey, can be recovered. An admin cannot recover their own account. A user without a passkey gets an [invitation](#post-tslugapiv1adminusersidinvitation) instead.

If the user has an open [assisted recovery request](#get-tslugapiv1adminrecovery-requests), it is closed once the email has been sent. If the email fails, the request stays open. If the request cannot be closed after the email was sent, the call still returns `200`, the error is logged, and the request stays listed. An admin can then [dismiss](#post-tslugapiv1adminrecovery-requestsiddismiss) it.

Issuing again cancels the user's earlier recovery if it is still `pending` or `opened`, and deletes its grant. No event is recorded for that cancellation.

**Success `200`**

```json
{ "ok": true, "id": "<recovery uuid>", "expiresAt": 1796659500000 }
```

`id` is used by the list and cancel routes. `expiresAt` is the link expiry in Unix milliseconds, 15 minutes after the issue.

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | Step-up window closed. |
| `404` | `{"ok": false, "error": "Unknown user"}` | No such user in this tenant. |
| `409` | `{"ok": false, "error": "This user cannot be recovered"}` | The user exists but is not eligible: the admin's own account, a suspended account, no verified email, or no passkey. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. No email is sent. |
| `502` | `{"ok": false, "error": "The recovery email could not be sent. Try again."}` | Mail failed. The new recovery is cancelled and its grant deleted. An earlier recovery that this request cancelled stays cancelled. The `recovery_issued` event is kept. The user's recovery request, if any, stays open. |
| `503` | `{"ok": false, "error": "Email links are unavailable for this origin"}` | `RP_ORIGIN` does not resolve to one origin. Nothing is stored. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/users/<user-id>/recovery \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' -d '{}'
```

---

## GET /t/:slug/api/v1/admin/recoveries

Returns one page of assisted recoveries for the tenant, newest first (`created_at` descending, then `id` descending). This route has no step-up and no rate limit. Query parameters are optional:

| Parameter | Default | Accepted values and behavior |
| --- | --- | --- |
| `page` | `1` | Positive safe integer. Clamped to the last page, or `1` when there are no matches. |
| `pageSize` | `10` | Integer from `1` through `100`. |
| `status` | empty | Empty, or one of `pending`, `opened`, `completed`, `cancelled` or `expired`. Filters the derived status below. |
| `q` | empty | Trimmed, at most 256 characters. Case-insensitive literal substring match on the user's username, full name and email, and on the name of the admin who issued the recovery. |

Invalid values return `400` with `{"ok": false, "error": "Invalid recoveries query"}`.

**Status.** Derived when the row is read. The first rule that matches applies:

1. `completed`: `completed_at` is set.
2. `cancelled`: `cancelled_at` is set.
3. `opened`: `opened_at` is set and less than 10 minutes have passed since it. This is the lifetime of the grant.
4. `expired`: `opened_at` is set and 10 minutes or more have passed.
5. `pending`: not opened and the time is before `expiresAt`.
6. `expired`: not opened and `expiresAt` has passed.

**Success `200`**

```json
{
  "ok": true,
  "total": 1,
  "page": 1,
  "pageSize": 10,
  "recoveries": [
    {
      "id": "recovery-uuid",
      "userId": "user-uuid",
      "username": "alice",
      "fullName": null,
      "email": "alice@example.com",
      "createdBy": "admin-user-uuid",
      "createdByName": "sam",
      "createdAt": 1796659200000,
      "expiresAt": 1796660100000,
      "openedAt": null,
      "completedAt": null,
      "cancelledAt": null,
      "status": "pending"
    }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ok` | `true` | Successful response. |
| `total` | integer | Number of matching recoveries across all pages. |
| `page` | integer | Effective page after clamping. |
| `pageSize` | integer | Requested page size. |
| `recoveries` | array | Recoveries on the effective page, possibly empty. |
| `recoveries[].id` | string | Recovery UUID. |
| `recoveries[].userId`, `username`, `fullName`, `email` | string or `null` | The user the recovery is for. |
| `recoveries[].createdBy`, `createdByName` | string | The admin who issued it, by ID and by username at the time. |
| `recoveries[].createdAt`, `expiresAt` | integer | Unix milliseconds. `expiresAt` is the link expiry. |
| `recoveries[].openedAt`, `completedAt`, `cancelledAt` | integer or `null` | Unix milliseconds. |
| `recoveries[].status` | string | `pending`, `opened`, `completed`, `cancelled` or `expired`. |

The response never contains the link token or its hash.

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "Invalid recoveries query"}` | A query parameter is out of range or not allowed. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS 'http://localhost:5173/t/acme/api/v1/admin/recoveries?status=pending&pageSize=10' \
  -H 'Cookie: aegis_session=<value>'
```

---

## POST /t/:slug/api/v1/admin/recoveries/:id/cancel

Cancels an assisted recovery that is `pending` or `opened`. Send `{}` as the body. Cancelling only removes access: the recovery's grants are deleted, so no passkey can be registered with them. It works after the link was opened, until the new passkey is stored or the 10-minute grant window ends. It needs no step-up. Each cancel records `recovery_cancelled`, which names the admin and the user.

Guards run in this order: `requireSession`, `requireAdmin`, `authRateLimit`.

**Success `200`**

```json
{ "ok": true }
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `404` | `{"ok": false, "error": "Unknown recovery"}` | No recovery with this ID in the tenant. |
| `409` | `{"ok": false, "error": "This recovery is already finished"}` | The recovery is `completed`, `cancelled` or `expired`. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/recoveries/<recovery-id>/cancel \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' -d '{}'
```

---

## GET /t/:slug/api/v1/admin/recovery-requests

Lists the tenant's open assisted recovery requests, oldest first. A request is made by a signed-out user at [`POST /recover/assisted/request`](../recover/README.md#post-tslugapiv1recoverassistedrequest). Listing it does not prove who made it. Check the person's identity before issuing a link from it with [`POST /admin/users/:id/recovery`](#post-tslugapiv1adminusersidrecovery).

Only requests made in the last 7 days are listed. A request is listed only for a user who can still be recovered: active, with a verified email and at least one passkey. Requests that fail these rules are not listed. This route has no step-up and no rate limit. Query parameters are optional:

| Parameter | Default | Accepted values and behavior |
| --- | --- | --- |
| `page` | `1` | Positive safe integer. Clamped to the last page, or `1` when there are no matches. |
| `pageSize` | `10` | Integer from `1` through `100`. |

Invalid values return `400` with `{"ok": false, "error": "Invalid recovery requests query"}`.

**Success `200`**

```json
{
  "ok": true,
  "total": 1,
  "page": 1,
  "pageSize": 10,
  "requests": [
    {
      "id": "request-uuid",
      "userId": "user-uuid",
      "username": "alice",
      "fullName": null,
      "email": "alice@example.com",
      "createdAt": 1796659200000
    }
  ]
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `ok` | `true` | Successful response. |
| `total` | integer | Number of open requests across all pages. |
| `page` | integer | Effective page after clamping. |
| `pageSize` | integer | Requested page size. |
| `requests` | array | Requests on the effective page, possibly empty. |
| `requests[].id` | string | Request UUID. Used by the dismiss route. |
| `requests[].userId`, `username`, `fullName`, `email` | string or `null` | The user who made the request. |
| `requests[].createdAt` | integer | Unix milliseconds when the request was made. |

The response never contains a link token.

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `400` | `{"ok": false, "error": "Invalid recovery requests query"}` | A query parameter is out of range or not a number. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS 'http://localhost:5173/t/acme/api/v1/admin/recovery-requests?page=1&pageSize=10' \
  -H 'Cookie: aegis_session=<value>'
```

---

## POST /t/:slug/api/v1/admin/recovery-requests/:id/dismiss

Closes one open assisted recovery request, so it is no longer listed. Use it for a request you will not act on. Dismissing changes nothing else: the user's account, passkeys, and any recovery link already issued are left alone. The user may make a new request afterwards. Send `{}` as the body.

Each dismissal records `recovery_request_dismissed`, which names the admin and the affected user. The event and the delete run in one batch, so only the request that is removed records the event. If two admins dismiss the same request at once, one succeeds and the other gets `404`.

Guards run in this order: `requireSession`, `requireAdmin`, `authRateLimit`. It needs no step-up.

**Success `200`**

```json
{ "ok": true }
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Invalid tenant slug"}` | Slug fails the pattern. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `404` | `{"ok": false, "error": "Unknown request"}` | No open request with this ID in the tenant. It may be unknown, expired, already closed, or belong to another tenant. Nothing is recorded. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/recovery-requests/<request-id>/dismiss \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' -d '{}'
```

---

## POST /t/:slug/api/v1/admin/users/status

Suspends or reactivates 1 to 50 users of this tenant. This service refuses a suspended user from their next request. Tokens already issued to apps cannot be revoked: an ID token stays valid for up to 60 minutes. Design: [ADR 0012](../../../adr/0012-suspension-and-roles.md).

Guards run in this order: `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp`. The route needs an open [step-up](../dash/stepup.md) window.

| Field | Type | Validation |
| --- | --- | --- |
| `userIds` | array of strings | 1 to 50 distinct user IDs. |
| `status` | string | `active` or `suspended`. |

- The request applies to all listed users or to none. If any ID is not in this tenant, the response is `404` and nothing changes.
- A user already in the requested state is left alone and gets no event. `changed` counts only the users whose status changed.
- Suspending also deletes the user's sessions, authorization codes, recovery links, grants and enrollment invitation, and cancels open assisted recoveries. No `recovery_cancelled` event is written for those. Passkeys, TOTP and history stay.
- Reactivating restores access with the same passkeys and TOTP. Sessions and links from before the suspension stay invalid.
- The acting admin must still be an active admin when the change is written. An admin cannot change their own account.
- Each change records `user_suspended` or `user_reactivated`, with the acting admin and the user.

**Success `200`**

```json
{ "ok": true, "changed": 2 }
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Provide 1-50 distinct user IDs"}` | `userIds` is missing, not an array, empty, longer than 50, or has repeats. |
| `400` | `{"ok": false, "error": "Status must be active or suspended"}` | `status` has another value. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin, or lost the admin role or was suspended before the change was written. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `404` | `{"ok": false, "error": "Unknown user"}` | Any ID is not a user of this tenant. Nothing changes. |
| `409` | `{"ok": false, "error": "You cannot change your own account"}` | `userIds` includes the acting admin. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/users/status \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"userIds":["<user-id>"],"status":"suspended"}'
```

---

## POST /t/:slug/api/v1/admin/users/:id/role

Sets the role of one user of this tenant to `admin` or `user`. The change applies on the user's next request. Design: [ADR 0012](../../../adr/0012-suspension-and-roles.md).

Guards run in this order: `requireSession`, `requireAdmin`, `authRateLimit`, `requireStepUp`. The route needs an open [step-up](../dash/stepup.md) window.

| Field | Type | Validation |
| --- | --- | --- |
| `role` | string | `admin` or `user`. |

- An admin cannot change their own role. The acting admin must still be an active admin when the change is written.
- `changed` is `true` when the role changed and `false` when the user already had it. Nothing is written in the `false` case.
- Granting writes `admin_granted`. Revoking writes `admin_revoked`. Each names the acting admin and the user.

**Success `200`**

```json
{ "ok": true, "changed": true }
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Role must be user or admin"}` | `role` has another value. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin, or lost the admin role or was suspended before the change was written. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `404` | `{"ok": false, "error": "Unknown user"}` | No such user in this tenant. |
| `409` | `{"ok": false, "error": "You cannot change your own account"}` | The user is the acting admin. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Non-GET request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/users/<user-id>/role \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' -d '{"role":"admin"}'
```

---

## Audit Log

`GET /t/:slug/api/v1/admin/audit` returns the tenant's durable sign-ins, OIDC authorizations, OIDC app registrations and changes, passkey recoveries, assisted recovery issues and cancellations, dismissed assisted recovery requests, user creations, invitations, enrollments and contact detail changes. It shares pagination and filters with the [Activity Log](../dash/README.md#activity-log) and also accepts `q` for literal substring search across event ID, actor, action, and service. Use `kind=oidc_client_registered` to find app registrations, `kind=oidc_client_updated`, `kind=oidc_client_disabled` or `kind=oidc_client_enabled` to find app changes, and `kind=recovery_issued` or `kind=recovery_cancelled` to find assisted recoveries. Use `kind=recovery_request_dismissed` to find dismissed requests. Making a request records no event, because the requester is not signed in. A completed assisted recovery is recorded as `passkey_recovered`, as self-service recovery is. Status and role changes record `user_suspended`, `user_reactivated`, `admin_granted` and `admin_revoked`, which you can filter by `kind` in the same way. A contact details change records `tenant_contact_updated`, which you can filter by `kind` too. The `status` parameter accepts `success` or `failed`, but only successful events are recorded, so `status=failed` returns no events. The web UI has no status filter.

The event response adds `actorUserId`, `actorName` (username at the time of the event), and nullable `subjectUserId`. App registration and its audit entry commit together. A rejected duplicate registration creates no audit entry.

Each event also has `ipAddress` and `userAgent`, or `null` when the request did not supply them. `ipAddress` is taken only from `CF-Connecting-IP`, and `X-Forwarded-For` is ignored. `userAgent` is client-supplied text, cut to 512 characters, with control characters removed. Both are personal data. A daily job sets both to `null` once an event is 90 days old. The event itself is kept. Search `q` does not match these two fields, and the CSV export includes them. Events recorded before this change have `null` values. See [ADR 0013](../../../adr/0013-audit-request-details.md).

The [dashboard activity log](../dash/README.md#activity-log) never returns `ipAddress` or `userAgent`.

## OIDC apps

`GET /t/:slug/api/v1/admin/services` returns `{ ok, services, total, page, pageSize }`. Optional query parameters are `page` (default `1`), `pageSize` (default `10`, range `1`–`100`), `q` (literal substring of name, client ID, or redirect URI), `date` (`YYYY-MM-DD`, UTC), and `status` (`active` or `disabled`). Any other `status` value returns `400`. Results are newest first, with ties ordered by client ID.

The optional `scope` parameter (`openid`, `profile` or `email`) returns only apps that have that scope enabled. It combines with `q`, `date`, `status`, paging and `total`. Any other `scope` value, including an empty one, returns `400` with `{"ok": false, "error": "Invalid services query"}`.

`POST /t/:slug/api/v1/admin/services` accepts `application/json` with `name`, `clientId`, `redirectUri`, and optional `scopes`. The name has 1–120 characters after trimming. The client ID has 3–64 lowercase letters, digits, dots, underscores, or hyphens and starts with a letter or digit. The redirect URI must be HTTPS, with HTTP allowed for `localhost`, `127.0.0.1`, and `[::1]`. It must be at most 2048 characters and contain no credentials, wildcards, or fragment. Authorization matches the stored URI exactly.

Include optional `scopes` to set the app's allowlist. It is an array of distinct supported names, and it must include `openid`. The supported names are `openid`, `profile`, and `email`. Omit the list to use `["openid", "profile", "email"]`. Unsupported or repeated names are rejected with `400`. `scopeIds` is no longer accepted and returns `400`.

On success, `201` returns `{ ok: true, service }`. Each service in the GET, POST and PATCH responses contains `name`, `clientId`, stable `clientUuid`, `redirectUri`, `createdAt` (Unix milliseconds), `status`, and `scopes`. `status` is `active` or `disabled`. New apps are `active`. `scopes` lists the enabled names in the order `openid`, `profile`, `email`. Apps send these names in the [authorize](../oidc/README.md#scopes) `scope` parameter.

For example, this request creates an app that may use `openid` and `email`:

```json
{
  "name": "Example app",
  "clientId": "example-app",
  "redirectUri": "http://localhost:5174/callback",
  "scopes": ["openid", "email"]
}
```

The response `service` includes:

```json
{ "scopes": ["openid", "email"] }
```

With this allowlist, `scope=openid email` is accepted. A request for `profile` returns `invalid_scope` on authorize. Guards run in this order: `requireSession`, `requireAdmin`, `bodyLimit` (8 KiB), `authRateLimit`, `requireStepUp`. Registering needs an open [step-up](../dash/stepup.md) window, the same as editing an app. While the window is closed, the route returns `403` `Confirm with an existing passkey first` and stores no app and no event. Invalid requests return `400`, duplicate client IDs in the same tenant return `409`, bodies above 8192 bytes return `413`, and `429` is returned by the rate limit. Responses use `Cache-Control: no-store`. See [Guard order](#guard-order) for session and role errors. The registration event records the request's `ipAddress` and `userAgent` (see [Audit Log](#audit-log)).

---

## PATCH /t/:slug/api/v1/admin/services/:clientUuid

Changes one app of this tenant. Send any non-empty subset of the fields below. Fields you leave out keep their values. The client ID and `clientUuid` never change. Design: [ADR 0008](../../../adr/0008-pkce-and-sessions.md#update-2026-12-29-app-status-and-editing).

Guards run in this order: `requireSession`, `requireAdmin`, `bodyLimit` (8 KiB), `authRateLimit`, `requireStepUp`. The route needs an open [step-up](../dash/stepup.md) window.

| Field | Type | Validation |
| --- | --- | --- |
| `name` | string | Optional. Same rules as [registration](#oidc-apps). |
| `redirectUri` | string | Optional. Same rules as [registration](#oidc-apps). |
| `scopes` | array of strings | Optional. Same rules as [registration](#oidc-apps). It replaces the app's allowlist and must include `openid`. |
| `status` | string | Optional. `active` or `disabled`. |

- An empty body, or a body with a field that is not listed above, returns `400` and changes nothing.
- The request applies in one batch. If any value fails validation, nothing changes.
- `changed` is `false` when every given field already has that value. Nothing is written and no audit event is recorded in that case.
- A name, redirect URI or scope change records `oidc_client_updated`. A status change records `oidc_client_disabled` or `oidc_client_enabled`. A request that changes both records both. Each event is written in the same batch as the change and names the acting admin and the app.
- Changing the redirect URI, or setting `status` to `disabled`, also deletes the app's unused authorization codes. After a redirect URI change, sign-in to that app stops until the app uses the new address.
- A disabled app is refused by `/oidc/authorize`, `/oidc/token` and `/oidc/userinfo`, the same way as an unknown app. Sign-in works again with the same client ID after the app is enabled. Apps may keep the sessions they already have.
- A removed scope gets `invalid_scope` at [authorize](../oidc/authorize.md). A code that carries it gets `invalid_grant` at [token](../oidc/token.md). Access tokens that carry it fail at [UserInfo](../oidc/userinfo.md). ID tokens already issued stay valid up to 60 minutes.
- If another request changed the app after it was read, the response is `409` and nothing changes. Reload and try again.

**Success `200`**

```json
{
  "ok": true,
  "changed": true,
  "service": {
    "name": "Example app",
    "clientId": "example-app",
    "clientUuid": "<client uuid>",
    "redirectUri": "http://localhost:5174/callback",
    "createdAt": 1796659200000,
    "status": "disabled",
    "scopes": ["openid", "email"]
  }
}
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Provide name, redirectUri, scopes or status"}` | The body is empty, has an unknown field, or has a `name` or `redirectUri` that is not a string. |
| `400` | `{"ok": false, "error": "Expected a JSON object"}` | The body is not a JSON object, for example an array or invalid JSON. |
| `400` | `{"ok": false, "error": "Status must be active or disabled"}` | `status` has another value. |
| `400` | Registration messages, such as `{"ok": false, "error": "<field message>"}` | A field fails the [registration](#oidc-apps) rules. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `404` | `{"ok": false, "error": "Unknown app"}` | No app with this UUID in this tenant. |
| `409` | `{"ok": false, "error": "This app was just changed. Reload and try again."}` | The app changed between the read and the write. Nothing changes. |
| `413` | `{"ok": false, "error": "Request body is too large"}` | Body above 8 KiB. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. |

```sh
curl -sS -X PATCH http://localhost:5173/t/acme/api/v1/admin/services/<client-uuid> \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"status":"disabled"}'
```

---

## POST /t/:slug/api/v1/admin/services/status

Disables or enables 1 to 50 OIDC apps of this tenant in one request. A disabled app is refused at `/oidc/authorize`, `/oidc/token` and `/oidc/userinfo`, as described in [PATCH](#patch-tslugapiv1adminservicesclientuuid). The route follows the same pattern as [user status](#post-tslugapiv1adminusersstatus) (see [ADR 0012](../../../adr/0012-suspension-and-roles.md)).

Guards run in this order: `requireSession`, `requireAdmin`, `bodyLimit` (8 KiB), `authRateLimit`, `requireStepUp`. The route needs an open [step-up](../dash/stepup.md) window.

| Field | Type | Validation |
| --- | --- | --- |
| `clientUuids` | array of strings | 1 to 50 distinct app UUIDs (`clientUuid`), each 1 to 64 characters. |
| `status` | string | `active` or `disabled`. |

- The body must contain only `clientUuids` and `status`. Any other field returns `400`.
- The request applies to all listed apps or to none. If any UUID is not an app of this tenant, the response is `404` and nothing changes.
- An app already in the requested state is left alone and gets no event. `changed` counts only the apps whose status changed.
- Disabling also deletes the unused authorization codes of each app being disabled. Apps may keep the sessions they already have.
- The status changes, the authorization code deletions and the audit events are written in one batch. Each changed app records `oidc_client_disabled` or `oidc_client_enabled`, with the acting admin, the app, and the request's `ipAddress` and `userAgent` (see [Audit Log](#audit-log)).

**Success `200`**

```json
{ "ok": true, "changed": 2 }
```

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Expected a JSON object"}` | The body is not a JSON object, for example an array or invalid JSON. |
| `400` | `{"ok": false, "error": "Provide only clientUuids and status"}` | The body has any other field. |
| `400` | `{"ok": false, "error": "Provide 1-50 distinct app IDs"}` | `clientUuids` is missing, not an array, empty, longer than 50, has repeats, or has a value that is not a string of 1 to 64 characters. |
| `400` | `{"ok": false, "error": "Status must be active or disabled"}` | `status` has another value. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | No valid session. |
| `403` | `{"ok": false, "error": "Forbidden"}` | Session user is not an admin. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `404` | `{"ok": false, "error": "Unknown app"}` | Any UUID is not an app of this tenant. Nothing changes. |
| `413` | `{"ok": false, "error": "Request body is too large"}` | Body above 8 KiB. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. The error is logged on the server and not returned. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/admin/services/status \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"clientUuids":["<client-uuid>"],"status":"disabled"}'
```

---

## PUT /t/:slug/api/v1/admin/contact

Replaces the Contact Us details of this tenant: a support email, a phone number, a web link and a note. Users see them at [`GET /dash/contact`](../dash/README.md#get-tslugapiv1dashcontact). Every save replaces all four values. There is no partial update.

Guards run in this order: `requireSession`, `requireAdmin`, `bodyLimit` (8 KiB), `authRateLimit`, `requireStepUp`. The route needs an open [step-up](../dash/stepup.md) window.

**Request body.** A JSON object with exactly four keys, `email`, `phone`, `url` and `note`. Each value is a string or `null`. A value that is `null` or an empty string after trimming clears the stored value.

| Field | Type | Validation |
| --- | --- | --- |
| `email` | string or `null` | Trimmed and lowercased. Same rules as [Email address rules](../recover/README.md#email-address-rules). |
| `phone` | string or `null` | Trimmed. 3 to 32 characters, each a digit, a space, `+`, `(`, `)`, `.` or `-`. |
| `url` | string or `null` | Trimmed. HTTPS only (`https://`, case-insensitive). At most 2048 characters. No whitespace, backslash or control character, and no credentials. Must name a host. |
| `note` | string or `null` | Trimmed. At most 500 characters. Line breaks are allowed (CRLF is stored as LF). Tabs and other control characters are rejected. |

The fields are checked in this order: body shape, `email`, `phone`, `url`, `note`. The first failure returns `400` and changes nothing.

**Behavior.** Saving works as follows:

- The four values are stored only if at least one of them differs from the stored value. In that case the `tenant_contact_updated` event is written in the same batch as the change. The event names the acting admin and holds no contact values. It also holds the request's `ipAddress` and `userAgent`.
- Saving the values already stored returns `changed: false`. Nothing is written and no event is recorded.
- Two admins saving at the same time: the later save wins. There is no version check.

**Success `200`**

```json
{
  "ok": true,
  "changed": true,
  "contact": {
    "email": "support@example.com",
    "phone": "+32 2 123 45 67",
    "url": "https://example.com/help",
    "note": "Office hours are 9 to 17, Monday to Friday."
  }
}
```

`contact` holds the values as stored, after trimming. An unset value is `null`. Responses use `Cache-Control: no-store`.

**Errors**

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "Expected a JSON object"}` | The body is not a JSON object, for example invalid JSON or an array. |
| `400` | `{"ok": false, "error": "Provide email, phone, url and note as text or null"}` | A key is missing or unknown, or a value is neither a string nor `null`. |
| `400` | `{"ok": false, "error": "Email must be a valid address"}` | `email` is not a valid address. |
| `400` | `{"ok": false, "error": "Phone must be 3 to 32 characters: digits, spaces, +, (), . or -"}` | `phone` fails the pattern. |
| `400` | `{"ok": false, "error": "URL must be an HTTPS URL without spaces, backslashes or credentials, up to 2048 characters"}` | `url` fails a rule in the table above. |
| `400` | `{"ok": false, "error": "Note must be 500 characters or fewer, without control characters"}` | `note` is too long or has a control character other than a line break. |
| `401` | `{"ok": false, "error": "Unauthorized"}` | `requireSession` failure. |
| `403` | `{"ok": false, "error": "Forbidden"}` | The session user is not an admin. |
| `403` | `{"ok": false, "error": "Confirm with an existing passkey first"}` | [Step-up](../dash/stepup.md) window closed. |
| `413` | `{"ok": false, "error": "Request body is too large"}` | Body above 8 KiB. |
| `415` | `{"ok": false, "error": "Content-Type must be application/json"}` | Request without a JSON `Content-Type`. |
| `429` | `{"ok": false, "error": "Too many requests"}` | Rate limit. |
| `500` | `{"ok": false, "error": "Server error"}` | Database error. The error is logged on the server and not returned. |

```sh
curl -sS -X PUT http://localhost:5173/t/acme/api/v1/admin/contact \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' \
  -d '{"email":"support@example.com","phone":null,"url":null,"note":null}'
```

---

## How to promote a user

Use [`POST /admin/users/:id/role`](#post-tslugapiv1adminusersidrole) to change roles. The first admin of a tenant has to be set with SQL, because no admin exists yet to call the route. The tenant is identified by `tenants.id`, the UUID, not by the slug.

```sh
sqlite3 .cloudflare/state/v3/d1/miniflare-D1DatabaseObject/[0-9a-f]*.sqlite "UPDATE users SET role='admin' WHERE tenant_id = '<tenant uuid>' AND username = '<name>'"
```

For the deployed D1 database, run `pnpm exec cf d1 query 6b492111-7b13-44a4-b4fa-7ee471ae7686 --sql "..."` (`cf d1 query` has no `--local` mode). To demote a user, set `role='user'` in the same statement.

After the update, the user's next request to an admin route succeeds without a new sign-in. The user's existing session cookie stays valid until it expires.

---

## Not implemented

- Deleting OIDC apps. Set the app's `status` to `disabled` instead.
- More than one redirect URI per app.
- Confidential clients. Apps are public clients with no secret.
- Changing an app's client ID.
- Bulk changes to apps other than their status.
