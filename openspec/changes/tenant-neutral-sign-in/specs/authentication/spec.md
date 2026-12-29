## ADDED Requirements

### Requirement: Tenant-Neutral Passkey Sign-In
`POST /api/v1/login/{options,verify}` MUST sign a user in without a tenant or username, applying `authRateLimit` and the same assertion checks as the tenant sign-in. The tenant MUST come only from the account matching both credential ID and `userHandle`. (Governs `BR-02`, `BR-05`, `BR-14`, `US-U02`; Status: Implemented)

#### Scenario: AC-U02.5 — Sign in without naming a tenant
- **WHEN** a user with a passkey in one tenant completes sign-in at `/login`
- **THEN** the Worker records `sign_in` in that tenant, sets a session cookie with `Path=/t/<slug>` for that tenant only, and returns its slug

#### Scenario: AC-U02.6 — Failures reveal nothing
- **WHEN** the challenge is unknown, expired, reused or issued by a tenant's sign-in, or the passkey is unknown, has no or another account's `userHandle`, or has a bad signature
- **THEN** the Worker returns the same HTTP `400` answer and creates no session

#### Scenario: Same credential ID in two tenants
- **WHEN** two tenants hold a credential with the same ID
- **THEN** only the account whose `userHandle` was presented, and whose key signed the challenge, is signed in

#### Scenario: Suspended account
- **WHEN** a suspended user completes a valid assertion at `/login`
- **THEN** the Worker returns HTTP `403` with `ACCOUNT_DISABLED`, does not name the tenant, and creates no session

### Requirement: Sign-In Requests Must Be JSON
Both sign-in `verify` routes MUST reject a request whose `Content-Type` is not `application/json` with HTTP `415`, so another website cannot sign a visitor in to an account it controls. (Governs `BR-05`, `US-U02`; Status: Implemented)

#### Scenario: Assertion posted by a cross-site form
- **WHEN** a valid assertion is posted as `text/plain` or as form data to either `verify` route
- **THEN** no session is created, no cookie is set, and the challenge is not consumed

### Requirement: Passkey Labels Name the Tenant
Registration options MUST label new passkeys with the username followed by the tenant name, in enrollment, backup passkey registration and recovery. (Governs `BR-02`, `US-U02`; Status: Implemented)

#### Scenario: AC-U02.7 — Tell accounts apart in the passkey list
- **WHEN** user `an` of the tenant named `Acme` registers a passkey
- **THEN** the options carry the name `an (Acme)`

### Requirement: Neutral Home Page
The home page MUST NOT link to a fixed tenant. It SHALL offer tenant-neutral sign-in and MAY list tenants remembered in the same browser. (Governs `BR-02`, `US-U02`; Status: Implemented)

#### Scenario: First visit
- **WHEN** someone opens the home page in a browser that has never signed in
- **THEN** it shows a sign-in button and names no tenant
