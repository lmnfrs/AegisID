## ADDED Requirements

### Requirement: Application Scope Filter
`GET /t/:slug/api/v1/admin/services` MUST accept an optional `scope` and return only the tenant's apps for which that scope is enabled. (Governs `BR-02`, `BR-19`, `US-A04`; Status: Implemented)

#### Scenario: AC-A04.3 — Filter apps by scope
- **WHEN** a tenant admin lists apps with `scope=email`
- **THEN** only apps with `email` enabled are returned and counted, and an unsupported scope name returns HTTP `400`

### Requirement: Bulk Application Status Change
`POST /t/:slug/api/v1/admin/services/status` MUST set the status of 1 to 50 of the tenant's apps in one atomic batch, requiring `authRateLimit` and step-up. (Governs `BR-02`, `BR-06`, `BR-16`, `BR-17`, `US-A04`; Status: Implemented)

#### Scenario: AC-A04.4 — Disable several apps
- **WHEN** a tenant admin with an open step-up window disables three apps, one of which is already disabled
- **THEN** two apps change, two `oidc_client_disabled` events are recorded, their unused authorization codes are deleted, and the response has `changed: 2`

#### Scenario: Unknown app in the selection
- **WHEN** one ID in the request does not belong to the tenant
- **THEN** the Worker returns HTTP `404` and no app changes
