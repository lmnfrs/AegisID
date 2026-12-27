# Account Recovery

## Purpose

Define self-service two-factor account recovery (verified email link + RFC 6238 TOTP), single-use recovery JWT grants, atomic passkey replacement and session wipe, abuse controls, and planned assisted recovery.

## Requirements

### Requirement: Backup Passkey Recovery Priority and Recovery Independence
Users who retain a backup passkey SHOULD sign in with it and revoke the lost credential in the portal without invoking recovery. Recovery MUST run independently via `recovery_tokens` and `recovery_grants` and MUST NOT revert an active account to un-enrolled status if recovery fails or expires. (Governs `BR-08`, `BR-09`, `US-U05`; Status: Implemented)

#### Scenario: AC-U05.1 — Backup passkey priority without recovery flow
- **WHEN** a user loses a primary passkey device while holding a backup passkey
- **THEN** the user signs in with the backup passkey, completes step-up, and revokes the lost credential via `DELETE /dash/passkeys/:id` without creating any recovery token or grant

### Requirement: Enumeration-Safe Self-Service Recovery Initiation
`POST /t/:slug/api/v1/recover/request` MUST enforce `authRateLimit` and fail-closed `requireTurnstile("recover_request")`, always returning neutral HTTP `200` `{ "ok": true }` for valid input regardless of account existence. A 15-minute single-use SHA-256-hashed link (`#token=...`) SHALL only be sent when the user has verified email and enrolled TOTP. (Governs `BR-10`, `BR-12`, `BR-14`, `US-U05`; Status: Implemented)

#### Scenario: AC-U05.2 — Enumeration-safe recovery initiation with rate limit and Turnstile
- **WHEN** a caller submits any valid email address with a valid Turnstile token to `POST /t/:slug/api/v1/recover/request`
- **THEN** the Worker always returns HTTP `200` `{ "ok": true }`, and sends a 15-minute `#token=...` link only if a matching tenant user has both `email_verified_at` and `totp_enrolled_at` set

### Requirement: Mandatory Two-Factor Recovery Verification (Email Link + TOTP)
`POST /t/:slug/api/v1/recover` MUST enforce `authRateLimit`, `requireTurnstile("recover")`, and generic `400` (`Invalid or expired`) on any error. It MUST verify both an unexpired tenant-matched `recovery_tokens` row (`kind='recover'`) AND a valid 6-digit RFC 6238 TOTP code (±1 step, `step > totp_last_step`), burning the token after 5 attempts. (Governs `BR-10`, `BR-12`, `BR-13`, `BR-14`, `US-U05`; Status: Implemented)

#### Scenario: AC-U05.3 — Two-factor recovery validation, replay prevention, and attempt burning
- **WHEN** a user submits a recovery token and 6-digit TOTP code to `POST /t/:slug/api/v1/recover`
- **THEN** the Worker increments `recovery_tokens.attempts` (deleting the token after 5 attempts), decrypts `totp_secret_enc` with AAD `tenantId:userId`, atomically advances `totp_last_step`, deletes the token, and rejects any missing, replayed, or invalid factor with generic `400`

### Requirement: Scoped Single-Use Recovery Grant and Atomic Passkey Replacement
Verified recovery MUST issue a 10-minute ES256 JWT (`aud="aegisid-recovery"`, `scope="register_passkey"`) backed by a single-use `recovery_grants` row and email an alert, never granting SSO or OIDC access. Completing `/recover/passkey/verify` MUST atomically register the new passkey, delete all old passkeys and sessions, log `passkey_recovered`, consume the grant, and email a notice. (Governs `BR-09`, `BR-11`, `BR-15`, `BR-16`, `US-U05`; Status: Implemented)

#### Scenario: AC-U05.4 — Scoped short-lived recovery grant cannot access SSO or OIDC
- **WHEN** `POST /t/:slug/api/v1/recover` returns the `aegisid-recovery` JWT
- **THEN** the token is valid for 10 minutes only on `/recover/passkey/{options,verify}` while its `recovery_grants` row exists, sets no session cookie, and is rejected by `/oidc/userinfo` and `/dash/*`

#### Scenario: AC-U05.5 — Atomic passkey replacement, session wipe, and account state preservation
- **WHEN** the user completes `POST /t/:slug/api/v1/recover/passkey/verify` with a live recovery grant, single-use challenge, nickname (1–64 chars), and verified WebAuthn attestation (`UV=required`)
- **THEN** a single D1 batch inserts the new passkey, deletes all other credentials and all sessions for the user, inserts `passkey_recovered` into `activity_events`, deletes the `recovery_grants` row, preserves `users.status`, and sends an email notice

### Requirement: Assisted Account Recovery
Users who lose both passkeys and TOTP (or email access) MUST complete organizational re-proofing before a tenant admin initiates assisted recovery. Assisted recovery grants MUST enforce the same bounds as self-service recovery: short-lived, single-use, credential-replacement only, no SSO/OIDC access, and preserved account status. (Governs `BR-09`, `BR-10`, `BR-11`, `US-U06`; Status: Planned — admin UI shell exists at `/t/:slug/admin/recovery-request`; Worker endpoints not yet implemented)

#### Scenario: AC-U06.1 — Mandatory organizational re-proofing before assisted recovery
- **WHEN** a user loses both passkeys and TOTP and asks an administrator for recovery
- **THEN** organizational identity re-proofing MUST finish before the tenant admin is allowed to initiate assisted recovery

#### Scenario: AC-U06.2 — Equivalent security bounds for assisted recovery
- **WHEN** a user accesses an admin-issued assisted recovery link or grant
- **THEN** the grant MUST remain short-lived, single-use, restricted to credential replacement, never issue an SSO session or OIDC tokens, and keep account status active
