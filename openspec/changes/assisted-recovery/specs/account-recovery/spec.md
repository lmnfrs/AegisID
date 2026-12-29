# Spec Delta

## MODIFIED Requirements

### Requirement: Assisted Account Recovery
Users who lose both passkeys and TOTP MUST complete organizational re-proofing before a tenant admin initiates assisted recovery. Assisted recovery grants MUST enforce the same bounds as self-service recovery: short-lived, single-use, credential-replacement only, no SSO/OIDC access, and preserved account status. (Governs `BR-09`, `BR-10`, `BR-11`, `US-U06`; Status: Implemented — recovery without mailbox access is not supported)

#### Scenario: AC-U06.1 — Mandatory organizational re-proofing before assisted recovery
- **WHEN** a user loses both passkeys and TOTP and asks an administrator for recovery
- **THEN** organizational identity re-proofing MUST finish before the tenant admin is allowed to initiate assisted recovery, and the admin UI requires the admin to confirm it

#### Scenario: AC-U06.2 — Equivalent security bounds for assisted recovery
- **WHEN** a user accesses an admin-issued assisted recovery link or grant
- **THEN** the grant MUST remain short-lived, single-use, restricted to credential replacement, never issue an SSO session or OIDC tokens, and keep account status active

## ADDED Requirements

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
