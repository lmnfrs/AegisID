# Spec Delta

## MODIFIED Requirements

### Requirement: Tenant OIDC Application Registration and Listing
`GET /admin/services` MUST list paginated tenant OIDC clients with their `status` and enabled `scopes` as names. `POST /admin/services` MUST enforce an 8 KiB limit, validate `name`, `clientId`, strict `redirectUri`, and optional `scopes` (including `openid`), reject duplicates (`409`), initialize `clientUuid` and `oidc_client_scopes`, and log `oidc_client_registered`. (Governs `BR-02`, `BR-04`, `BR-06`, `BR-16`, `BR-19`, `US-A04`; Status: Implemented)

#### Scenario: AC-A04.1 — Tenant-scoped OIDC client listing and creation
- **WHEN** a tenant admin calls `GET` or `POST /t/:slug/api/v1/admin/services`
- **THEN** all operations stay within `session.tenantId`, duplicate `clientId` returns HTTP `409`, and creation atomically inserts `oidc_clients`, `oidc_client_scopes`, and an `oidc_client_registered` audit event

#### Scenario: AC-A04.2 — Strict redirect URI and scope configuration validation
- **WHEN** a tenant admin submits an invalid `redirectUri` (wildcard, fragment, credentials, or non-loopback HTTP) or `scopes` that omits `openid`, repeats a name, or contains an unsupported name
- **THEN** the Worker rejects the request with HTTP `400` without storing the client

#### Scenario: Default and restricted scopes
- **WHEN** a tenant admin creates one app without `scopes` and another with `"scopes": ["email", "openid"]`
- **THEN** the responses and later listings show `["openid", "profile", "email"]` for the first and `["openid", "email"]` for the second

#### Scenario: Status in the list
- **WHEN** a tenant admin lists apps with `status=active` or `status=disabled`
- **THEN** only apps with that status are returned, and any other value returns HTTP `400`

## ADDED Requirements

### Requirement: Tenant OIDC Application Editing
`PATCH /admin/services/:clientUuid` MUST require step-up and MUST change only the given `name`, `redirectUri`, `scopes` and `status`, with the same validation as registration, in one atomic batch. The client ID and `clientUuid` MUST NOT change. (Governs `BR-02`, `BR-06`, `BR-17`, `BR-19`, `US-A04`; Status: Implemented)

#### Scenario: Change some fields
- **WHEN** an admin sends a valid subset of the fields
- **THEN** only those fields change and the response contains the updated app

#### Scenario: Invalid or empty change
- **WHEN** the body is empty, has an unknown field, or fails validation
- **THEN** the Worker returns HTTP `400` and changes nothing

#### Scenario: Unknown or foreign app
- **WHEN** the UUID does not belong to an app in the admin's tenant
- **THEN** the Worker returns HTTP `404`

#### Scenario: Step-up closed
- **WHEN** the step-up window is closed
- **THEN** the Worker returns HTTP `403` and changes nothing

#### Scenario: Concurrent edits
- **WHEN** the app changes between the server reading it and writing the edit
- **THEN** the Worker returns HTTP `409` and changes nothing
