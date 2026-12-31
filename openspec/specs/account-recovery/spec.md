# Account Recovery

## Purpose

Define self-service two-factor account recovery (verified email link + RFC 6238 TOTP), single-use recovery JWT grants, atomic passkey replacement and session wipe, abuse controls, and admin-initiated assisted recovery.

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
Users who lose both passkeys and TOTP MUST complete organizational re-proofing before a tenant admin initiates assisted recovery. Assisted recovery grants MUST enforce the same bounds as self-service recovery: short-lived, single-use, credential-replacement only, no SSO/OIDC access, and preserved account status. (Governs `BR-09`, `BR-10`, `BR-11`, `US-U06`; Status: Implemented — recovery without mailbox access is not supported)

#### Scenario: AC-U06.1 — Mandatory organizational re-proofing before assisted recovery
- **WHEN** a user loses both passkeys and TOTP and asks an administrator for recovery
- **THEN** organizational identity re-proofing MUST finish before the tenant admin is allowed to initiate assisted recovery, and the admin UI requires the admin to confirm it

#### Scenario: AC-U06.2 — Equivalent security bounds for assisted recovery
- **WHEN** a user accesses an admin-issued assisted recovery link or grant
- **THEN** the grant MUST remain short-lived, single-use, restricted to credential replacement, never issue an SSO session or OIDC tokens, and keep account status active

### Requirement: Assisted Recovery Link Exchange
`POST /t/:slug/api/v1/recover/assisted` MUST enforce `authRateLimit` and `requireTurnstile("recover_assisted")`, and MUST exchange an unexpired, unopened, uncancelled link token for a 10-minute recovery token exactly once. Every token failure MUST return the same HTTP `400`. (Governs `BR-11`, `BR-12`, `BR-14`, `US-U06`; Status: Implemented)

#### Scenario: Valid assisted link
- **WHEN** the user submits a live link token for an active account in the same tenant
- **THEN** the Worker returns an `aegisid-recovery` token backed by a `recovery_grants` row, without asking for TOTP or setting a session cookie, and emails the user a notice

#### Scenario: Unusable assisted link
- **WHEN** the link token is unknown, expired, already opened, cancelled, replaced, or belongs to another tenant
- **THEN** the Worker returns HTTP `400` with `Invalid or expired` and creates no grant

#### Scenario: Simultaneous use
- **WHEN** two requests submit the same live link token at the same time
- **THEN** exactly one receives a recovery token

### Requirement: Assisted Recovery Completion
Completing an assisted recovery MUST, in one atomic batch, store the new passkey, delete all other passkeys and all sessions, and remove the TOTP secret, pending TOTP setup and other recovery grants. Self-service recovery MUST NOT remove TOTP. (Governs `BR-09`, `BR-11`, `BR-13`, `US-U06`; Status: Implemented)

#### Scenario: Assisted recovery removes the lost authenticator
- **WHEN** the user registers a new passkey with an assisted recovery grant
- **THEN** only the new passkey remains, TOTP is not enrolled, the recovery is marked completed, `passkey_recovered` is recorded, and the user can set up TOTP again after signing in

#### Scenario: Cancelled before completion
- **WHEN** an admin cancels the recovery after the link was opened but before the new passkey is stored
- **THEN** registration returns HTTP `401` and the user's passkeys, sessions and TOTP are unchanged

#### Scenario: Self-service recovery finishes first
- **WHEN** a user completes self-service recovery while an assisted recovery is pending or opened
- **THEN** the assisted recovery is cancelled, its link and grant stop working, and TOTP is kept

### Requirement: Assisted Recovery Request
`POST /t/:slug/api/v1/recover/assisted/request` MUST let a signed-out user ask for an assisted recovery by email address. It MUST enforce `authRateLimit` and `requireTurnstile("recover_assisted_request")`, and MUST return the same HTTP `200` `{ "ok": true }` for every valid email address. A request MUST NOT grant access, send email, or change the account. (Governs `BR-10`, `BR-14`, `US-U06`; Status: Implemented)

#### Scenario: AC-U06.3 — Enumeration-safe assisted recovery request
- **WHEN** a signed-out user submits a valid email address, whether or not it belongs to an account
- **THEN** the Worker returns HTTP `200` `{ "ok": true }` with `Cache-Control: no-store`, and sends no email

#### Scenario: Eligible account
- **WHEN** the email address is the verified address of an active user in the tenant who has a passkey
- **THEN** one open request is stored for that user, and the user's passkeys, sessions, TOTP and status are unchanged

#### Scenario: Ineligible account
- **WHEN** the address is unknown, unverified, in another tenant, or belongs to a suspended user or a user without a passkey
- **THEN** nothing is stored and the response is the same

#### Scenario: Invalid input
- **WHEN** the body has no valid email address
- **THEN** the Worker returns HTTP `400` and stores nothing

#### Scenario: Refused by abuse controls
- **WHEN** the rate limit is exceeded or the Turnstile check fails
- **THEN** the Worker returns HTTP `429` or `403` and stores nothing

### Requirement: Assisted Recovery Request Lifetime
A user MUST have at most one open assisted recovery request. A request MUST expire 7 days after it was made, and repeating it while it is open MUST NOT create another or extend it. Completing any recovery MUST remove the user's request. (Governs `BR-10`, `BR-14`, `US-U06`; Status: Implemented)

#### Scenario: Repeated request
- **WHEN** the same user's address is submitted again while a request is open
- **THEN** the original request and its time are unchanged

#### Scenario: Request after expiry
- **WHEN** the address is submitted after the earlier request expired
- **THEN** a new request replaces the expired one

#### Scenario: Recovery completed
- **WHEN** the user registers a new passkey through self-service or assisted recovery
- **THEN** the user's request is removed

### Requirement: Assisted Recovery Request Entry Point
The public recovery page MUST offer the assisted recovery request without first requiring an emailed link. After sending, it MUST NOT say whether an account was found, and MUST tell the user to contact an administrator so that their identity can be checked. (Governs `BR-10`, `BR-14`, `US-U06`; Status: Implemented)

#### Scenario: User without passkeys or authenticator
- **WHEN** a user opens `/t/:slug/recovery` and chooses the lost authenticator option
- **THEN** the page asks for an email address, sends the request, and shows the neutral next steps

#### Scenario: User already at the TOTP step
- **WHEN** a user who opened a self-service link chooses the lost authenticator option
- **THEN** the page opens the same request form
