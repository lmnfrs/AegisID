# Design

The decision record is [ADR 0014](../../../docs/adr/0014-tenant-neutral-sign-in.md).

## Routes

Both are public, outside `/t/:slug`, behind `authRateLimit` (with no slug, the limit is per IP address) and answer with `Cache-Control: no-store`. Like the tenant sign-in, they have no Turnstile check.

- `POST /api/v1/login/options` returns `{ challengeId, options }` with an empty `allowCredentials` and `userVerification: "required"`. It reads no input, so it can reveal nothing.
- `POST /api/v1/login/verify` takes `{ challengeId, response }` and returns `{ ok: true, slug, username }` with the session cookie of that tenant.

## Challenges

- `webauthn_challenges.tenant_id` is required, so neutral challenges get their own table, `login_challenges` (`id`, `challenge`, `expires_at`). A challenge of one kind can never be used on the other route.
- They last 5 minutes and are consumed with `DELETE ... RETURNING` before verification. Expired rows are deleted when a new one is saved.

## Finding the account

- The browser must return a `userHandle`. The account is found by credential ID **and** user handle together. A credential ID is unique only inside a tenant, and another tenant could hold the same ID. The user handle is 32 random bytes made by the server, so nobody can choose a matching one.
- If the lookup does not return exactly one row, sign-in fails.
- An index on `credentials (id)` serves this lookup.
- After the lookup, the tenant comes only from that row. Verification, the suspended check, the counter update and session creation are the same code as the tenant sign-in.

## Answers

- An unknown challenge, unknown passkey, wrong handle and bad signature all return the same `400 {"ok": false, "error": "Sign-in failed"}`.
- A suspended account gets `403` with `ACCOUNT_DISABLED`, only after a valid assertion. That answer does not name the tenant.

- Both `verify` routes, neutral and tenant, answer `415` to anything but JSON, before reading the body. Without this, another site could post its own valid assertion as a form and sign a visitor in to an account it controls.

## Session cookie

- `createSession` currently reads the slug from the URL for the cookie path. It gets the slug as an argument instead. The neutral route passes the slug from the database row.

## Labels

- `userName` in registration options becomes `<username> (<tenant name>)`, and `userDisplayName` the same, in enrollment, add passkey and recovery. The username comes first, because some authenticators cut long names. It is only a label: nothing reads it back.

## SPA

- `/login` ignores any `return` parameter. After sign-in it opens `/t/<slug>/dash/profile`, after checking the slug against the usual pattern.
- Home reads the remembered tenants from `localStorage` and links to `/t/<slug>/dash`.
