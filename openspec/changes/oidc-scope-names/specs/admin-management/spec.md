# Spec Delta

## MODIFIED Requirements

### Requirement: Tenant OIDC Application Registration and Listing
`GET /admin/services` MUST list paginated tenant OIDC clients with their enabled `scopes` as names. `POST /admin/services` MUST enforce an 8 KiB limit, validate `name`, `clientId`, strict `redirectUri`, and optional `scopes` (including `openid`), reject duplicates (`409`), initialize `clientUuid` and `oidc_client_scopes`, and log `oidc_client_registered`. (Governs `BR-02`, `BR-04`, `BR-06`, `BR-16`, `BR-19`, `US-A04`; Status: Partial)

#### Scenario: AC-A04.1 — Tenant-scoped OIDC client listing and creation
- **WHEN** a tenant admin calls `GET` or `POST /t/:slug/api/v1/admin/services`
- **THEN** all operations stay within `session.tenantId`, duplicate `clientId` returns HTTP `409`, and creation atomically inserts `oidc_clients`, `oidc_client_scopes`, and an `oidc_client_registered` audit event

#### Scenario: AC-A04.2 — Strict redirect URI and scope configuration validation
- **WHEN** a tenant admin submits an invalid `redirectUri` (wildcard, fragment, credentials, or non-loopback HTTP) or `scopes` that omits `openid`, repeats a name, or contains an unsupported name
- **THEN** the Worker rejects the request with HTTP `400` without storing the client

#### Scenario: Default and restricted scopes
- **WHEN** a tenant admin creates one app without `scopes` and another with `"scopes": ["email", "openid"]`
- **THEN** the responses and later listings show `["openid", "profile", "email"]` for the first and `["openid", "email"]` for the second
