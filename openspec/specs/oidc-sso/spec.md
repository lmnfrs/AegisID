# OIDC Single Sign-On

## Purpose

Define the tenant-scoped OpenID Connect Authorization Code + PKCE (S256) provider endpoints, discovery metadata, ES256 JWKS publication, per-client scope allowlists, and UserInfo endpoint. This implementation is partial and is not conformance-tested.

## Requirements

### Requirement: Tenant-Scoped Discovery and JWKS Publication
Each tenant MUST serve OIDC discovery metadata at `GET /t/:slug/.well-known/openid-configuration` and its ES256 public signing key at `GET /t/:slug/api/v1/oidc/jwks` without exposing private key scalar `d`. (Governs `BR-02`, `BR-06`, `US-U03`; Status: Implemented)

#### Scenario: Tenant discovery document lookup
- **WHEN** a Relying Party requests `GET /t/:slug/.well-known/openid-configuration` for a valid tenant and matching origin
- **THEN** the Worker returns HTTP `200` with `issuer`, `authorization_endpoint`, `token_endpoint`, `userinfo_endpoint`, `jwks_uri`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code"]`, `id_token_signing_alg_values_supported: ["ES256"]`, `token_endpoint_auth_methods_supported: ["none"]`, `code_challenge_methods_supported: ["S256"]`, `scopes_supported: ["openid", "profile", "email"]`, and `authorization_response_iss_parameter_supported: true`

#### Scenario: Public signing JWK lookup
- **WHEN** a Relying Party requests `GET /t/:slug/api/v1/oidc/jwks` for an existing tenant
- **THEN** the Worker returns `{ keys: [{ kty: "EC", crv: "P-256", x, y, kid, alg: "ES256", use: "sig" }] }` with `Access-Control-Allow-Origin: *` and never exposes `d`

### Requirement: Mandatory Authorization Code Flow with PKCE and Exact Redirect Matching
`GET /t/:slug/api/v1/oidc/authorize` MUST validate `client_id` and exact `redirect_uri` before redirecting, enforce `response_type=code`, `code_challenge_method=S256`, valid 43-char `code_challenge`, and a `scope` of space-separated names containing `openid`, whose supported names are all permitted for the client. (Governs `BR-06`, `BR-19`, `US-U03`; Status: Implemented — `nonce` propagation is Planned)

#### Scenario: AC-U03.1 — Validate PKCE, redirect URI, and client scopes
- **WHEN** a Relying Party redirects to `/authorize` with an unknown `client_id` or mismatched `redirect_uri`
- **THEN** the Worker returns HTTP `400` directly (`Invalid client or redirect_uri`) without redirecting

#### Scenario: Reject missing PKCE S256 or disallowed scope
- **WHEN** a registered client sends `code_challenge_method != S256`, invalid `code_challenge`, duplicate parameters, or a `scope` that is malformed, lacks `openid`, or names a supported scope not enabled for the client
- **THEN** the Worker redirects to `redirect_uri` with `error`, `error_description`, valid `state`, and `iss`

#### Scenario: AC-U03.3 — Silent SSO across clients within the same tenant
- **WHEN** a user holds a valid tenant session cookie and requests `/authorize` for App B in the same tenant with a fresh PKCE challenge
- **THEN** the Worker skips re-authentication, updates `sessions.last_client_id`, logs `oidc_authorized` in `activity_events`, stores a single-use SHA-256-hashed code (60s TTL) in `auth_codes`, and redirects to App B with `code`, `state`, and `iss`

#### Scenario: Redirect unauthenticated user to tenant login
- **WHEN** an unauthenticated browser requests `/authorize` with valid client parameters
- **THEN** the Worker redirects to `/t/:slug/login?return=<encoded-authorize-path-and-query>`

### Requirement: Single-Use Authorization Code Exchange and ES256 Token Issuance
`POST /t/:slug/api/v1/oidc/token` MUST apply `authRateLimit`, require form-urlencoded input, atomically delete the hashed code via `DELETE ... RETURNING`, verify expiry, tenant, client, redirect URI, constant-time `S256(code_verifier) == code_challenge`, and client scopes, then issue ES256 `id_token` and `access_token`. (Governs `BR-06`, `BR-19`, `US-U03`; Status: Implemented — `nonce` claim propagation is Planned)

#### Scenario: AC-U03.2 — PKCE verification and ES256 token issuance
- **WHEN** a Relying Party posts valid `grant_type=authorization_code`, `code`, `client_id`, `redirect_uri`, and `code_verifier` to `/token`
- **THEN** the code is deleted atomically and the Worker returns `Cache-Control: no-store` with `access_token` (`aud=aegisid-oidc-access`, 3600s TTL), `id_token` (`aud=client_id`, ES256, `iss`, `sub`, `iat`, `exp`, `jti`, optional `preferred_username`), `token_type: "Bearer"`, and `scope` as the granted space-separated names

#### Scenario: Burn authorization code on PKCE mismatch
- **WHEN** a caller submits a valid code with a wrong `code_verifier` or mismatched `redirect_uri`
- **THEN** the code row is still deleted and the Worker returns HTTP `400` `{ "error": "invalid_grant" }`

#### Scenario: Scope disabled between authorization and exchange
- **WHEN** a client exchanges a code whose granted scopes include one that has since been disabled for the client
- **THEN** the Worker returns HTTP `400` `{ "error": "invalid_grant" }` and issues no tokens

### Requirement: Per-Client Scope Allowlist and UserInfo Resource
Each `oidc_clients` row MUST preserve an immutable `client_uuid` and its own allowlist of enabled scopes, which app registration MUST create with `openid`. `GET`/`POST /t/:slug/api/v1/oidc/userinfo` MUST verify the ES256 `aegisid-oidc-access` Bearer token and release only claims permitted by granted and enabled scopes. (Governs `BR-06`, `BR-19`, `US-U03`; Status: Implemented)

#### Scenario: Scoped UserInfo claim release
- **WHEN** a client calls `GET` or `POST /t/:slug/api/v1/oidc/userinfo` with a valid Bearer token whose `scope` is `openid profile email`
- **THEN** the Worker returns `Cache-Control: no-store` with `sub`, `preferred_username`, and (when present) `email` and `email_verified`

#### Scenario: Reject insufficient or disabled scope on UserInfo
- **WHEN** a Bearer token lacks `openid` or references a scope disabled on the client
- **THEN** the Worker returns HTTP `403` (`insufficient_scope`) or `401` (`invalid_token`) with a `WWW-Authenticate` header

#### Scenario: Token issued with a scope mask before this change
- **WHEN** an unexpired access token carries a hexadecimal mask as its `scope`
- **THEN** UserInfo returns HTTP `403` (`insufficient_scope`) with `scope="openid"` in the `WWW-Authenticate` header

### Requirement: Standard Scope Name Handling
`/authorize` MUST treat `scope` as case-sensitive, space-separated names, MUST ignore names the provider does not support, and MUST grant each remaining name once. The granted names MUST be reported in the token response. (Governs `BR-06`, `BR-19`, `US-U03`; Status: Implemented)

#### Scenario: Standard client request
- **WHEN** an app with all supported scopes enabled requests `scope=openid profile email`
- **THEN** authorization succeeds and `/token` returns `"scope": "openid profile email"`

#### Scenario: Unsupported and repeated names
- **WHEN** an app requests `scope=email openid offline_access email`
- **THEN** authorization succeeds and `/token` returns `"scope": "openid email"`

#### Scenario: Hexadecimal mask
- **WHEN** an app requests `scope=15`
- **THEN** the Worker redirects to `redirect_uri` with `error=invalid_scope`

### Requirement: Application Changes Take Effect at Once
A disabled app MUST be refused by `/oidc/authorize`, `/oidc/token` and `/oidc/userinfo`. Changing an app's redirect URI or disabling it MUST delete its unused authorization codes. (Governs `BR-06`, `BR-19`, `US-U03`, `US-A04`; Status: Implemented)

#### Scenario: Disabled app
- **WHEN** a disabled app sends a user to `/oidc/authorize`, exchanges a code or calls UserInfo
- **THEN** the Worker returns HTTP `400` without redirecting, `invalid_grant`, or `invalid_token`, as for an unknown app

#### Scenario: Changed redirect URI
- **WHEN** an app's redirect URI is changed
- **THEN** the old URI is refused by `/oidc/authorize`, and codes issued for it can no longer be exchanged

#### Scenario: Removed scope
- **WHEN** a scope is removed from an app
- **THEN** requests for it return `invalid_scope`, and access tokens that carry it are refused by UserInfo

#### Scenario: Enabled again
- **WHEN** the app is enabled again
- **THEN** sign-in works with the same client ID
