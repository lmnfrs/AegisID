# API reference: enrollment

Source: `src/worker/enroll/index.ts`, mounted at `/t/:slug/api/v1/enroll`. Not dev-gated. An invited user registers a passkey and TOTP here. Invitations are issued by [admin routes](../admin/README.md#post-tslugapiv1adminusersidinvitation). Design: [ADR 0010](../../../adr/0010-enrollment-invitations.md).

This page describes the implementation's behavior only. It makes no claim of AAL2 (NIST SP 800-63B) compliance or OIDC conformance.

| Method | Path | Middleware, in order | Purpose |
| --- | --- | --- | --- |
| POST | `/enroll/start` | `authRateLimit`, `requireTurnstile("enroll_start")` | Exchange the link token for a transaction token |
| POST | `/enroll/passkey/options` | `authRateLimit`, `requireEnrollment` | Passkey registration options |
| POST | `/enroll/passkey/verify` | `authRateLimit`, `requireEnrollment` | Hold the verified passkey as pending, return a TOTP secret |
| POST | `/enroll/complete` | `authRateLimit`, `requireEnrollment` | Check the TOTP code and commit the enrollment |

## Common behavior

- `requireEnrollment` reads `Authorization: Bearer <transaction token>`. The token must be live and belong to this tenant.
- Every step requires the user to be active and have no passkey.
- `401 {"ok": false, "error": "Unauthorized"}` covers a bad slug, an unknown tenant, and any bad, expired, replaced or spent token.
- `429` is the [rate limit](../recover/README.md#rate-limiting). `403` on `start` is a [Turnstile](../recover/README.md#turnstile-public-routes) failure. `500 {"ok": false, "error": "Server error"}` is an unexpected error.
- Handler responses send `Cache-Control: no-store`.

## POST /enroll/start

Body: `{"token": "<link token>"}`. Send the Turnstile token in `cf-turnstile-response`.

`200`:

```json
{
  "ok": true,
  "token": "<transaction token>",
  "expiresAt": 1798398727643,
  "user": { "username": "alice", "fullName": "Alice Example", "email": "alice@example.com" }
}
```

`expiresAt` is 15 minutes away, or the invitation's expiry if that is sooner. The link stays valid until enrollment completes. Each `start` invalidates the previous transaction token and clears any pending passkey and TOTP secret.

## POST /enroll/passkey/options

Body: `{}`. `200`: `{"ok": true, "challengeId": "<id>", "options": {...}}`. The challenge is single use, bound to the invited user, and lasts 5 minutes.

`options.user.name` and `options.user.displayName` are both `<username> (<tenant name>)`, for example `alice (Acme)`. The label only helps the user tell accounts apart in the browser's passkey list. The server never reads it back (ADR 0014).

## POST /enroll/passkey/verify

Body: `{"challengeId": string, "response": <RegistrationResponseJSON>, "nickname": string (1-64 chars)}`

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true, "otpauth": "otpauth://...", "secret": "<base32>"}` | Passkey verified and held as pending. It cannot sign in yet. |
| `400` | `nickname must be 1-64 characters`, `response is required`, `Unknown, expired or already used challenge`, `Registration not verified` | Bad input or failed verification. |
| `409` | `Passkey already registered` | The credential ID already exists in this tenant. |

Calling it again replaces the pending passkey and the TOTP secret.

## POST /enroll/complete

Body: `{"code": "123456"}`

| Status | Body | Condition |
| --- | --- | --- |
| `200` | `{"ok": true}` | Enrolled. No session is created; the user signs in with the new passkey. |
| `400` | `Invalid code` | Wrong TOTP code. The user can retry until the transaction expires. |
| `409` | `Register a passkey first` or `Passkey already registered` | No pending passkey, or the credential ID was taken in the meantime. |

One D1 batch inserts the credential, sets the TOTP columns and `email_verified_at`, records `user_enrolled` and deletes the invitation. A notice email follows. If that email fails, the failure is logged and the response is still `200`.
