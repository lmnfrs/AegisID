# Self-Service Portal and Step-Up

## Purpose

Define signed-in user portal capabilities under `/t/:slug/api/v1/dash/*`: profile inspection, five-minute step-up verification, multi-passkey management, recovery email verification, and staged TOTP enrollment.

## Requirements

### Requirement: Tenant-Scoped Personal Profile Inspection
`GET /t/:slug/api/v1/dash/me` MUST return only the authenticated user's profile, tenant details, derived enrollment status, email verification status, TOTP status, server-read role, and latest session summary with `Cache-Control: no-store`, never exposing secrets or foreign accounts. (Governs `BR-02`, `BR-15`, `US-U04`; Status: Implemented)

#### Scenario: AC-U04.1 — Tenant-scoped profile visibility
- **WHEN** a signed-in user calls `GET /t/:slug/api/v1/dash/me`
- **THEN** all D1 queries filter strictly by `session.tenantId` and `session.userId` and return only the caller's own profile, tenant info, and latest sign-in summary

### Requirement: Five-Minute Step-Up Re-Authentication Window
Sensitive dashboard mutations (passkey add/revoke, TOTP enroll/confirm, recovery email change) MUST enforce `requireStepUp` after `requireSession` and `authRateLimit`. `POST /dash/stepup/{options,verify}` MUST verify an assertion from one of the user's own passkeys (`UV=required`) and set `sessions.stepup_until` for 5 minutes. (Governs `BR-17`, `US-U07`; Status: Implemented)

#### Scenario: AC-U07.1 — Reject sensitive dashboard action without open step-up
- **WHEN** a signed-in user calls a step-up-guarded route while `sessions.stepup_until` is null or expired
- **THEN** `requireStepUp` responds with HTTP `403` (`Confirm with an existing passkey first`) and `Cache-Control: no-store`

#### Scenario: AC-U07.2 — Open step-up window with existing passkey
- **WHEN** a signed-in user completes `POST /t/:slug/api/v1/dash/stepup/{options,verify}` with one of their own passkeys and `userVerification: "required"`
- **THEN** the Worker updates the credential counter and `last_used_at`, sets `sessions.stepup_until = now + 300000`, and returns `{ ok: true, expiresAt }` (also inspectable via `GET /dash/stepup`)

### Requirement: Self-Service Multi-Passkey Management
Signed-in users MUST be able to list (`GET /dash/passkeys`), rename (`PATCH /dash/passkeys/:id`, 1–64 chars), register backup passkeys (`POST /dash/passkeys/register/{options,verify}` with `residentKey: "required"`, `UV=required`), and revoke passkeys (`DELETE /dash/passkeys/:id`). Revocation MUST atomically block deleting the user's last remaining passkey (`409`). (Governs `BR-08`, `BR-17`, `US-U04`; Status: Implemented — audit logging and email notices for dash passkey edits are Planned)

#### Scenario: AC-U04.2 — Inspect, register, rename, and revoke backup passkeys
- **WHEN** a signed-in user lists passkeys, renames one, or adds/revokes a passkey during an open step-up window
- **THEN** the Worker returns `id`, `nickname`, `transports`, `createdAt`, and `lastUsedAt`, rejects duplicate credential IDs with `409`, and deletes revoked passkeys when more than one exists

#### Scenario: Prevent removing the last remaining passkey
- **WHEN** a user with only one credential calls `DELETE /t/:slug/api/v1/dash/passkeys/:id` during an open step-up window
- **THEN** the single-statement SQL check deletes zero rows and the Worker returns HTTP `409` (`Cannot remove your only passkey`)

### Requirement: Recovery Email Change and Verification
`POST /t/:slug/api/v1/dash/email` MUST require step-up, validate/normalize the email, reject addresses owned by another user in the tenant with generic `409`, and email a 15-minute single-use SHA-256-hashed `verify_email` link (`#token=...`). `users.email` MUST update only when `POST /t/:slug/api/v1/email/verify` (rate-limited + Turnstile) consumes the token. (Governs `BR-12`, `BR-14`, `BR-17`, `US-U04`; Status: Implemented)

#### Scenario: AC-U04.4 — Two-step recovery email verification
- **WHEN** a user submits a new email to `POST /dash/email` and later redeems the emailed token at `POST /email/verify`
- **THEN** `users.email` stays unchanged until the single-use `verify_email` token is atomically deleted within 15 minutes, after which `users.email` and `users.email_verified_at` are updated

### Requirement: Two-Phase TOTP Recovery Factor Enrollment
`POST /dash/totp/enroll` and `POST /dash/totp/confirm` MUST require step-up. Enrollment MUST stage an AES-256-GCM encrypted 160-bit secret (AAD `tenantId:userId`) in `pending_totp` bound to the active session without modifying any active factor; confirmation MUST verify a 6-digit RFC 6238 code and atomically promote it to `users`. (Governs `BR-13`, `BR-15`, `BR-17`, `US-U04`; Status: Implemented — audit logging and email notice on TOTP update are Planned)

#### Scenario: AC-U04.3 — Secure staged TOTP enrollment without exposing stored secrets
- **WHEN** a user calls `POST /dash/totp/enroll` and confirms with a valid 6-digit code via `POST /dash/totp/confirm`
- **THEN** the `otpauth://` URI and base32 secret are returned once with `Cache-Control: no-store`, the active TOTP factor changes only upon valid confirmation, and no endpoint ever returns stored TOTP secrets afterward

### Requirement: Tenant Contact Details
`GET /t/:slug/api/v1/dash/contact` MUST return the contact email, phone, link and note of the session's tenant to any signed-in user, with `Cache-Control: no-store`. Unset values MUST be `null`. (Governs `BR-02`, `US-U09`; Status: Implemented)

#### Scenario: AC-U09.1 — View the organization's contact details
- **WHEN** a signed-in user opens Contact Us
- **THEN** the page shows the values their own tenant's admin entered, or tells them to contact their administrator when none are set

### Requirement: Tenants Remembered in the Browser
The portal SHALL list tenants signed in to on the same browser, storing only their slug and name, and SHALL let the user remove them. The list MUST NOT grant access: opening a tenant runs its normal session check. The server MUST NOT reveal a user's accounts in other tenants. (Governs `BR-02`, `US-U09`; Status: Implemented)

#### Scenario: AC-U09.2 — Switch between tenants
- **WHEN** a user who has signed in to two tenants on this browser picks the other one in the tenant menu
- **THEN** its portal opens if that session is still valid, and its sign-in page opens otherwise
