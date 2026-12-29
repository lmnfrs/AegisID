# Authentication and Enrollment

## Purpose

Define passwordless passkey-only authentication (targeting NIST SP 800-63B-4 AAL2 without claiming compliance), server-side browser SSO sessions, logout, and first-time account enrollment.

## Requirements

### Requirement: Passkey-Only Sign-In with User Verification
Passkey (WebAuthn/FIDO2) with `userVerification: "required"` and strict `RP_ID`/`RP_ORIGIN` binding MUST be the sole sign-in method (`POST /t/:slug/api/v1/login/{options,verify}`). Passwords and standalone TOTP sign-in SHALL NOT exist, and challenges MUST expire in 5 minutes and be consumed atomically via `DELETE ... RETURNING`. (Governs `BR-05`, `BR-14`, `US-U02`; Status: Implemented)

#### Scenario: AC-U02.1 — Passkey-only authentication portal
- **WHEN** a user requests `POST /t/:slug/api/v1/login/options`
- **THEN** the server applies `authRateLimit`, issues WebAuthn authentication options with `userVerification: "required"` (discoverable or filtered by matched username), and never exposes password or TOTP sign-in

#### Scenario: AC-U02.2 — Full WebAuthn assertion validation
- **WHEN** a user submits a WebAuthn assertion to `POST /t/:slug/api/v1/login/verify`
- **THEN** the Worker consumes the single-use challenge for the tenant, verifies credential ownership, `userHandle`, challenge, `expectedOrigin`, `RP_ID`, UP/UV flags (`requireUserVerification: true`), and signature, then updates `credentials.counter` and `last_used_at`

#### Scenario: Reject replayed or cross-tenant WebAuthn challenge
- **WHEN** a caller submits an expired, already-used, wrong-kind, or cross-tenant `challengeId`
- **THEN** `takeChallenge` returns null and the Worker responds with HTTP `400` without creating a session

### Requirement: Browser SSO Session Lifecycle and Logout
Verified passkey sign-in MUST create a server-side session stored as SHA-256 `sessions.id_hash` (8-hour TTL), set an `HttpOnly`, `SameSite=Lax`, tenant-scoped cookie (`Secure` on HTTPS), and log `sign_in` in `activity_events`. `POST /t/:slug/api/v1/login/logout` MUST delete the session row and clear the cookie immediately. (Governs `BR-15`, `BR-16`, `US-U02`; Status: Implemented — idle timeout and failed-login audit logging are Planned)

#### Scenario: AC-U02.3 — SSO session creation and sign-in activity record
- **WHEN** WebAuthn assertion verification succeeds on `POST /t/:slug/api/v1/login/verify`
- **THEN** the Worker cleans expired sessions, inserts a `sign_in` event in `activity_events`, stores the hashed session row linked via `sign_in_event_id`, and sets the tenant-scoped session cookie

#### Scenario: AC-U02.4 — Logout and immediate session revocation
- **WHEN** a signed-in user calls `POST /t/:slug/api/v1/login/logout`
- **THEN** the Worker deletes the matching `sessions` row for `(id_hash, tenant_id)` and clears the session cookie and any legacy root cookie

### Requirement: Account Lifecycle Enforcement During Authentication
Accounts with `users.status = 'suspended'` or without any registered passkey (`pending_enrollment`) MUST be blocked from authenticating or retaining active sessions. (Governs `BR-07`, `US-U01`, `US-U02`; Status: Implemented — audit logging of failed sign-ins is Planned)

#### Scenario: AC-U01.1 — Pre-activation and suspended login block
- **WHEN** a user with no passkey (`pending_enrollment`) or `users.status = 'suspended'` attempts to sign in
- **THEN** authentication MUST be rejected without issuing an SSO session, and a suspended user with a valid passkey assertion receives HTTP `403` with code `ACCOUNT_DISABLED`

### Requirement: First-Time Account Enrollment
Provisioned users MUST complete external identity proofing, receive a single-use SHA-256-hashed enrollment link, register a passkey with `userVerification: "required"`, and bind an AES-256-GCM encrypted TOTP factor to activate their account. (Governs `BR-07`, `BR-12`, `BR-13`, `BR-15`, `US-U01`; Status: Implemented — proofing happens outside the system, which cannot verify it)

#### Scenario: AC-U01.2 — Secure enrollment magic link issuance
- **WHEN** organizational identity proofing is completed and a tenant admin approves enrollment for a pending user
- **THEN** the system MUST generate a ≥128-bit random token stored only as SHA-256 hash, bound to `user_id` and `tenant_id` in `enrollment_invitations`, valid for 24 hours, and email it to the user's address, which stays unverified until enrollment completes

#### Scenario: AC-U01.3 — Enrollment link verification and scoped session
- **WHEN** the user opens a valid, unused, unexpired enrollment link
- **THEN** the system MUST grant an enrollment transaction of at most 15 minutes, scoped strictly to credential binding, that replaces any earlier one, and reject expired or completed links. The page tells the user to contact an admin

#### Scenario: AC-U01.4 — Initial passkey registration with User Verification
- **WHEN** the user submits a WebAuthn attestation inside a valid enrollment transaction
- **THEN** the server MUST require `userVerification: "required"` and hold the credential as pending for `(tenant_id, user_id)`, so it cannot sign in before enrollment completes

#### Scenario: AC-U01.5 — Initial TOTP binding and activation completion
- **WHEN** the user scans the TOTP QR code (`otpauth://`) and confirms the first valid 6-digit code
- **THEN** the server MUST, in one batch, store the passkey and `totp_secret_enc` (AES-256-GCM), mark the invited email verified, log `user_enrolled`, and consume the link, and then send a notice email

### Requirement: Suspension Applies to Every Access Path
A suspended user MUST be refused by session-guarded routes, `/oidc/authorize`, `/oidc/token`, `/oidc/userinfo` and every recovery step, on the next request. Responses before a valid passkey assertion MUST NOT reveal that an account is suspended. (Governs `BR-07`, `BR-14`, `US-U02`; Status: Implemented)

#### Scenario: Open session
- **WHEN** a user is suspended while signed in
- **THEN** the next `/dash/*` or `/admin/*` request returns HTTP `401` and `/oidc/authorize` redirects to sign-in

#### Scenario: OIDC tokens
- **WHEN** a suspended user's authorization code is exchanged or their access token is sent to UserInfo
- **THEN** the Worker returns `invalid_grant` or `invalid_token`

#### Scenario: Recovery
- **WHEN** a suspended user requests recovery, or uses a recovery link or grant issued before the suspension
- **THEN** no link is sent, no passkey is registered, and the responses match those for an unknown account or invalid link

#### Scenario: Reactivated user
- **WHEN** the user is made active again
- **THEN** they can sign in with their existing passkey, and sessions and links from before the suspension stay invalid
