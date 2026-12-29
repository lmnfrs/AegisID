# Spec Delta

## MODIFIED Requirements

### Requirement: Account Lifecycle Enforcement During Authentication
Accounts with `users.status = 'suspended'` or without any registered passkey (`pending_enrollment`) MUST be blocked from authenticating or retaining active sessions. (Governs `BR-07`, `US-U01`, `US-U02`; Status: Implemented — audit logging of failed sign-ins is Planned)

#### Scenario: AC-U01.1 — Pre-activation and suspended login block
- **WHEN** a user with no passkey (`pending_enrollment`) or `users.status = 'suspended'` attempts to sign in
- **THEN** authentication MUST be rejected without issuing an SSO session, and a suspended user with a valid passkey assertion receives HTTP `403` with code `ACCOUNT_DISABLED`

## ADDED Requirements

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
