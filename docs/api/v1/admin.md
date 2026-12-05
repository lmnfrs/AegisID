# API reference: admin routes (tenant admin role)

This document describes the HTTP behavior implemented in `src/worker/admin/index.ts` (admin routes), mounted at `/t/:slug/api/v1/admin` by `src/worker/index.ts`. The session check is `requireSession` and the role check is `requireAdmin`, both in `src/worker/lib/session.ts`. These routes are **not dev-gated**. Examples use the local development origin `http://localhost:5173` and the tenant slug `acme`. Every response is described from the handler code. Only one route exists today, a placeholder. See [Not implemented](#not-implemented).

The cookie session is set by `POST /t/:slug/api/v1/login/verify`. See [login.md](login.md). The signed-in user routes are in [dash.md](dash.md). Design background: [ADR 0008](../../adr/0008-pkce-and-sessions.md).

## Route summary

| Method | Path | Access | Middleware, in order | Purpose |
| --- | --- | --- | --- | --- |
| GET | `/t/:slug/api/v1/admin/ping` | Session cookie and `admin` role | `requireSession`, `requireAdmin` | Placeholder that proves the admin guard |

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

A placeholder. It returns the caller's role, and it exists to show that the admin guard works. It has no other purpose and will not stay in this form when the real admin routes are added.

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

## How to promote a user

There is no admin API for roles yet. Set the role with SQL. The tenant is identified by `tenants.id`, the UUID, not by the slug.

```sh
pnpm exec wrangler d1 execute DB --local --command "UPDATE users SET role='admin' WHERE tenant_id = '<tenant uuid>' AND username = '<name>'"
```

Use `--remote` instead of `--local` for the deployed D1 database. To demote a user, set `role='user'` in the same statement.

After the update, the user's next request to an admin route succeeds without a new sign-in. The user's existing session cookie stays valid until it expires.

---

## Not implemented

- Admin user routes (list, create, disable, change role). Nothing under `/admin` exists except `ping`.
- Services routes.
- Audit log routes.
- Recovery-request routes.
- A role-change API. Roles are changed with SQL, as shown above.
- The SPA admin pages render mock data (`src/web/context/mock/AdminContext.tsx`). They do not call these routes. The SPA only uses `role` from `GET /dash/me` to decide whether to show the admin pages. That check is in the browser, and the server guard above is the actual access control.
