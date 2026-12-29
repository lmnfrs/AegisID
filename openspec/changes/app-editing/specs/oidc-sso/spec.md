# Spec Delta

## ADDED Requirements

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
