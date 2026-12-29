# API reference: step-up

Step-up is a short window on the signed-in session that opens after the user re-proves they hold one of their own passkeys. Sensitive routes refuse to run while the window is closed. This page covers the routes in `src/worker/dash/stepup.ts` (mounted at `/t/:slug/api/v1/dash/stepup`), the guard in `src/worker/lib/stepup.ts`, and the SPA screen. Design background: [ADR 0009](../../../adr/0009-passkey-management.md). The stepup routes sit behind `requireSession`, so everything in [dash.md](README.md#authentication) about the cookie, the JSON `Content-Type` and the `400`, `401` and `415` errors applies. Examples use `http://localhost:5173`, tenant `acme` and the cookie `aegis_session`.

## How it works

- The window is `sessions.stepup_until` (migration 0006), a Unix millisecond time on the session row. It is open while that time is in the future.
- It lasts 5 minutes from a successful `POST /stepup/verify`. It is not consumed by one action, so a cancelled prompt or a second action inside the window needs no new confirmation. It cannot be extended without a new passkey assertion.
- It lives on the server, tied to the session. Logout or session expiry closes it. The browser holds no token for it, and the client cannot set it.
- It proves possession of a passkey the user already has (user verification required). It does not sign the user in again and never creates a session.

## Routes that need an open window

| Route | Why |
| --- | --- |
| `POST /dash/passkeys/register/options` and `POST /dash/passkeys/register/verify` | Adding a passkey adds a way to sign in. |
| `DELETE /dash/passkeys/:id` | Removing a passkey removes a way to sign in. |
| `POST /dash/totp/enroll` and `POST /dash/totp/confirm` | TOTP is part of recovery. Enroll returns the plaintext secret. |
| `POST /dash/email` | The recovery email decides where recovery links go. |
| `POST /admin/users` and `POST /admin/users/:id/invitation` | A stolen admin cookie could otherwise create another account. |
| `POST /admin/users/:id/recovery` | A stolen admin cookie could otherwise start a recovery that replaces a user's passkeys and TOTP. |
| `POST /admin/users/status` and `POST /admin/users/:id/role` | A stolen admin cookie could otherwise suspend users or grant the admin role. |
| `POST /admin/services` | A stolen admin cookie could otherwise register an app with a redirect URI of its choice. |
| `PATCH /admin/services/:clientUuid` | A stolen admin cookie could otherwise point an app's redirect URI at another site, or turn an app off. |
| `POST /admin/services/status` | A stolen admin cookie could otherwise turn off up to 50 apps in one request. |
| `PUT /admin/contact` | A stolen admin cookie could otherwise send users to a fake support address from Contact Us. |

While the window is closed each of these returns, before running the handler:

```json
{"ok": false, "error": "Confirm with an existing passkey first"}
```

with status `403` and headers `Cache-Control: no-store` and `Pragma: no-cache`. The guard runs after `requireSession` and `authRateLimit`. Passkey rename does not need it.

## GET /t/:slug/api/v1/dash/stepup

Reports the window state. A page uses it to choose between acting and sending the user to the confirm screen. The sensitive routes enforce the window themselves, so this is not a security check.

**Success `200`**

```json
{"ok": true, "open": true, "expiresAt": 1796659500000}
```

When closed: `{"ok": true, "open": false}`. `expiresAt` is Unix milliseconds. `500` `{"ok": false, "error": "Server error"}` if D1 fails.

## POST /t/:slug/api/v1/dash/stepup/options

Starts a confirmation. Send an empty JSON body (`{}`). Uses `authRateLimit`.

**Success `200`**

```json
{"ok": true, "challengeId": "<uuid>", "options": { "...": "WebAuthn authentication options" }}
```

`options` lists only the signed-in user's own credentials and requires user verification. The challenge is stored with `kind` `login`, bound to the user, expires after 5 minutes and is single use.

## POST /t/:slug/api/v1/dash/stepup/verify

Checks the assertion and opens the window. Uses `authRateLimit`.

**Request**

```json
{"challengeId": "<uuid from options>", "response": { "...": "AuthenticationResponseJSON" }}
```

**Success `200`**

```json
{"ok": true, "expiresAt": 1796659500000}
```

The credential counter and `last_used_at` are updated and `stepup_until` is set to now plus 5 minutes in one batch.

| Status | Body | Condition |
| --- | --- | --- |
| `400` | `{"ok": false, "error": "response is required"}` | `response` is missing or not an object. |
| `400` | `{"ok": false, "error": "Unknown, expired or already used challenge"}` | Unknown, expired, used or other-user challenge. A challenge is used up as soon as it is looked up. |
| `403` | `{"ok": false, "error": "Reauthentication failed"}` | The credential is unknown or belongs to another user, or the assertion does not verify. |
| `429` | `{"ok": false, "error": "Too many requests"}` | `authRateLimit` tripped. Includes `Retry-After: 60`. |
| `500` | `{"ok": false, "error": "Server error"}` | D1 or verification threw. Logged without request data. |

```sh
curl -sS -X POST http://localhost:5173/t/acme/api/v1/dash/stepup/options \
  -H 'Cookie: aegis_session=<value>' \
  -H 'Content-Type: application/json' -d '{}'
```

## The SPA screen

`/t/:slug/stepup?next=<path>` (`src/web/pages/StepUp.tsx`) looks like the sign-in screen. It sits behind `RequireSession`, so an anonymous visitor goes to sign-in first. It shows the signed-in username with one "Continue with Passkey" button and no username field. After success it opens the window and navigates to `next` with history replaced.

`next` is accepted only when it:

- starts with `/t/<slug>/dash/` for the same tenant,
- is at most 512 characters,
- has no backslash, no `..` segment and no control character.

Anything else falls back to `/t/<slug>/dash/profile`. Pages that need the window redirect here when `GET /stepup` says closed or when a call returns `403` with the message above. The helpers are in `src/web/lib/stepup.ts` (`safeNext`, `stepUpPath`, `getStepUpExpiry`, `confirmWithPasskey`).

The admin create-user and invitation dialogs do not redirect. They run the same passkey check in place through `useStepUpSubmit` (`src/web/hooks/useStepUpSubmit.ts`), so the form keeps its input.

## Protecting a new route

1. Mount the route under the `dash` router so `requireSession` runs first.
2. Add `requireStepUp` from `src/worker/lib/stepup.ts` after `authRateLimit`:

   ```ts
   thing.post("/thing", authRateLimit, requireStepUp, async (c) => { /* ... */ });
   ```

3. On the SPA side, on a `403` from the call, `navigate(stepUpPath(slug, location.pathname))`. Check `GET /stepup` on page load if the page should redirect before the user acts.
4. Add the route to the table above.

## Limits

- Not a second factor in the AAL sense and not a conformance claim. It is a recent passkey check on the current session.
- Someone holding the session cookie while the real user's window is open can use the open window.
- Closing the window early is not possible except by logging out.
- Revoking a passkey does not close sessions that used it.
