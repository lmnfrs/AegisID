# 0006. Email recovery with TOTP

- Status: Accepted
- Date: 2026-11-29

## Context

Sign-in is by passkey only. A user who loses every passkey has no way back into their account. Recovery needs a second factor that does not depend on the lost device. The chosen factor is a verified email address combined with a TOTP authenticator app. This path is weaker than a passkey, so it lowers the assurance of the whole system. It is a recovery path, not a sign-in method.

## Decision

- Recovery requires both a magic link sent to the verified email and a current TOTP code. A successful recovery issues a recovery token.
- Routes, mounted at `/t/:slug/api/v1` in `src/worker/recover/index.ts`:
  - Public: `POST /recover/request` (sends the link), `POST /recover` (takes the token and TOTP code) and `POST /email/verify` (the emailed link token alone authorizes it; single use, bound to one user and address).
  - Signed-in, cookie session (`requireSession`, mounted at `/t/:slug/api/v1/dash` by `src/worker/dash/index.ts`, see ADR 0008): `GET /dash/me`, `POST /dash/totp/enroll`, `POST /dash/totp/confirm` and `POST /dash/email` (sends the verification link). These replace the earlier dashboard Bearer token routes under `/t/:slug/api/v1/`.
- Recovery token: 32 random bytes, base64url. Only the SHA-256 hash is stored, in `recovery_tokens`. It expires 15 minutes after creation and is deleted on first successful use. Each request that matches the hash counts an attempt. After 5 attempts the row is deleted, so the 6th attempt burns the token.
- TOTP is RFC 6238: HMAC-SHA1, 6 digits, 30 second step. Verification accepts the previous, current and next step. Replay is blocked by `users.totp_last_step`. The update is conditional (`totp_last_step < step`), so two concurrent requests with the same code cannot both succeed.
- The TOTP secret is 160 bits, encrypted with AES-GCM under the secret `TOTP_ENC_KEY` (32 bytes, base64url). The AAD is `tenant:user`, so a ciphertext cannot be moved to another row.
- A successful `POST /recover` returns a JWT with audience `aegisid-recovery`, scope `register_passkey` and a 10 minute lifetime. The same signing key and issuer rules as ADR 0004 apply.
- Link origin comes from `expectedOrigin(RP_ORIGIN)`, never from the request `Host`. The link is `/t/:slug/recovery#token=...`. The token is in the URL fragment, so it is not sent to the server on page load. If the origin is an unresolved wildcard, no mail is sent.
- `POST /recover/request` returns the same `200 {ok: true}` for any well-formed email. It sends mail only when the address matches a user with a verified email and confirmed TOTP.
- A notification email goes to the account's address whenever a recovery completes.

## Consequences

- Email plus TOTP is weaker than a passkey. The overall assurance of the system drops to that of the weaker path, and this ADR does not claim AAL2 or any NIST level.
- A stolen session cookie, valid for up to 8 hours, can point the recovery email at an address the attacker controls, since `POST /dash/email` sends its verification link there. Before TOTP is confirmed, the same session can replace the pending TOTP secret through `POST /dash/totp/enroll`. After confirmation, `POST /dash/totp/enroll` returns 409.
- Anyone holding the verification link can complete `POST /email/verify`. This is intended, because the link is only sent to the address being verified.
- Recovery does not revoke existing passkeys. Whether it should is an open follow-up.
- The passkey register routes do not yet accept the recovery token. Today register is dev-only, so the recovery token has no effect on a production route until that follow-up lands.
- `TOTP_ENC_KEY` loss makes every TOTP secret unreadable, and recovery then fails for those users. Key rotation is not supported.
- `POST /recover/request` timing may reveal whether an address exists, since a send costs more time than no send. The response body does not reveal it.
- `TOTP_ENC_KEY` must be set as a secret in production and in previews with `cf workers secrets update`.
- Recovery routes use `authRateLimit` (ADR 0005). Its per-IP, per-slug limit is approximate.
- This ADR does not claim OIDC conformance.
