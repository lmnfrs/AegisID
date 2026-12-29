# Spec Delta

## MODIFIED Requirements

### Requirement: Tenant-Scoped User Provisioning, Disabling, and Role Assignment
Tenant admins MUST be able to provision new users, edit profile metadata, suspend/disable accounts (`users.status = 'suspended'`) while retaining `activity_events`, and change `users.role` (`admin` | `user`) strictly within their tenant, writing audit events for each mutation. (Governs `BR-03`, `BR-04`, `BR-07`, `BR-16`, `US-A01`; Status: Partial — editing profile metadata is Planned)

#### Scenario: AC-A01.2 — Account creation and suspension within tenant
- **WHEN** a tenant admin creates a user or suspends an existing user within their tenant
- **THEN** the new user starts without passkeys (`pending_enrollment`), suspended users (`status = 'suspended'`) are blocked from signing in, and historic audit logs remain intact

#### Scenario: AC-A01.3 — Tenant role assignment and audit trail
- **WHEN** a tenant admin updates a same-tenant user's role between `admin` and `user`
- **THEN** the updated role persists in `users.role`, applies on the next request, and writes an audit event

## ADDED Requirements

### Requirement: Account Change Safeguards
`POST /admin/users/status` and `POST /admin/users/:id/role` MUST require step-up, MUST refuse the acting admin as a target, and MUST only take effect while the acting admin is still an active admin. A tenant MUST NOT lose its last active admin. (Governs `BR-03`, `BR-07`, `BR-17`, `US-A01`; Status: Implemented)

#### Scenario: Own account
- **WHEN** an admin includes their own user ID in a status or role change
- **THEN** the Worker returns HTTP `409` and changes nothing

#### Scenario: Two admins act on each other
- **WHEN** the only two active admins suspend or demote each other at the same time
- **THEN** exactly one change succeeds and one active admin remains

#### Scenario: Step-up closed
- **WHEN** the step-up window is closed
- **THEN** the Worker returns HTTP `403` and changes nothing

### Requirement: Bulk Status Change
`POST /admin/users/status` MUST accept 1 to 50 distinct user IDs and a status of `active` or `suspended`, and MUST apply to all of them or none. Suspending MUST delete the users' sessions, authorization codes, recovery links, grants and invitations in the same batch. (Governs `BR-07`, `US-A01`; Status: Implemented)

#### Scenario: Suspend several users
- **WHEN** an admin suspends several users of the tenant
- **THEN** all are suspended, their sessions end, their passkeys and TOTP are kept, and each user whose status changed gets one audit event

#### Scenario: Unknown or foreign user in the list
- **WHEN** any ID does not belong to the admin's tenant
- **THEN** the Worker returns HTTP `404` and changes nothing

#### Scenario: Already in that state
- **WHEN** a listed user already has the requested status
- **THEN** the request succeeds and that user gets no audit event
