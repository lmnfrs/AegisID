# Spec Delta

## ADDED Requirements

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
