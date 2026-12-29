# Spec Delta

## MODIFIED Requirements

### Requirement: Admin Enrollment Approval and Assisted Recovery Initiation
Tenant admins MUST be able to approve first-time enrollment for same-tenant pending users (issuing a single-use SHA-256-hashed enrollment link) and initiate assisted recovery for same-tenant users after re-proofing (issuing a scoped recovery grant without changing active account status), logging both actions. (Governs `BR-02`, `BR-07`, `BR-09`, `BR-10`, `BR-11`, `BR-12`, `US-A02`, `US-A03`; Status: Implemented)

#### Scenario: AC-A02.1 — Validate tenant scope and pending status before enrollment approval
- **WHEN** a tenant admin invokes enrollment approval for a user
- **THEN** the server MUST confirm the user belongs to `session.tenantId` and has not completed passkey enrollment

#### Scenario: AC-A02.2 — Enrollment magic link generation and audit logging
- **WHEN** enrollment approval succeeds
- **THEN** the server MUST create a ≥128-bit random token stored only as SHA-256 hash with expiration, email the activation link, and write an audit event

#### Scenario: AC-A03.1 — Tenant scope check for assisted recovery
- **WHEN** a tenant admin initiates assisted recovery after organizational re-proofing
- **THEN** the server MUST verify `user.tenant_id == admin.tenant_id` before issuing a recovery link

#### Scenario: AC-A03.2 — Scoped assisted recovery issuance and audit logging
- **WHEN** assisted recovery is initiated for a valid same-tenant user
- **THEN** the server MUST issue a scoped single-use recovery link (credential replacement only, no SSO), preserve active account status, and record an audit event

## ADDED Requirements

### Requirement: Assisted Recovery Issuance Controls
`POST /admin/users/:id/recovery` MUST require step-up and MUST only issue for another active user in the tenant with a verified email and a passkey. It MUST email the link without returning it, and MUST cancel the user's earlier unfinished recovery. (Governs `BR-02`, `BR-10`, `BR-12`, `BR-17`, `US-A03`; Status: Implemented)

#### Scenario: Ineligible user
- **WHEN** the user is the admin, is suspended, has no verified email, or has no passkey
- **THEN** the Worker returns HTTP `409` and issues nothing

#### Scenario: Unknown or foreign user
- **WHEN** the user ID does not exist in the admin's tenant
- **THEN** the Worker returns HTTP `404`

#### Scenario: Step-up closed
- **WHEN** the admin's step-up window is closed
- **THEN** the Worker returns HTTP `403` and issues nothing

#### Scenario: Email cannot be sent
- **WHEN** sending the link fails
- **THEN** the Worker cancels the recovery and returns HTTP `502`

### Requirement: Assisted Recovery Tracking and Cancellation
`GET /admin/recoveries` MUST list the tenant's assisted recoveries with a status of `pending`, `opened`, `completed`, `cancelled` or `expired`, without tokens or hashes. `POST /admin/recoveries/:id/cancel` MUST stop an unfinished recovery, including one already opened. (Governs `BR-02`, `BR-04`, `BR-16`, `US-A03`; Status: Implemented)

#### Scenario: List recoveries
- **WHEN** a tenant admin calls `GET /admin/recoveries` with optional `page`, `pageSize`, `status` or `q`
- **THEN** the Worker returns only that tenant's recoveries, newest first, with `Cache-Control: no-store`, and HTTP `400` for invalid parameters

#### Scenario: Cancel an unfinished recovery
- **WHEN** a tenant admin cancels a pending or opened recovery
- **THEN** its link and grant stop working and `recovery_cancelled` is recorded

#### Scenario: Cancel a finished recovery
- **WHEN** the recovery is completed, cancelled or expired
- **THEN** the Worker returns HTTP `409` and changes nothing
