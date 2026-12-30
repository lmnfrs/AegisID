# Spec Delta

## ADDED Requirements

### Requirement: Assisted Recovery Request Review
`GET /admin/recovery-requests` MUST list the tenant's open assisted recovery requests, oldest first and paginated, with the user and the request time. Expired requests and requests from users who can no longer be recovered MUST NOT be listed. The admin UI MUST state that a request does not prove identity. (Governs `BR-02`, `BR-04`, `BR-10`, `US-A03`; Status: Implemented)

#### Scenario: AC-A03.3 — Tenant-scoped request review
- **WHEN** a tenant admin calls `GET /admin/recovery-requests` with optional `page` and `pageSize` (1–100)
- **THEN** the Worker returns only that tenant's open requests with `Cache-Control: no-store`, and HTTP `400` for invalid parameters

#### Scenario: Not an admin
- **WHEN** a signed-in user without the admin role calls a recovery request route
- **THEN** the Worker returns HTTP `403`

### Requirement: Issuing From a Recovery Request
An admin MUST act on a request through the existing `POST /admin/users/:id/recovery`, with the same identity confirmation, step-up and eligibility rules. The user's request MUST be closed once the link has been sent, and MUST stay open when issuing fails. (Governs `BR-10`, `BR-17`, `US-A03`; Status: Implemented)

#### Scenario: Link sent
- **WHEN** an admin issues an assisted recovery for a user with an open request
- **THEN** the link is emailed to the user's verified address and the request is no longer listed

#### Scenario: Email cannot be sent
- **WHEN** sending the link fails with HTTP `502`
- **THEN** the request is still listed

#### Scenario: Admin's own request
- **WHEN** the request belongs to the signed-in admin
- **THEN** the admin cannot issue the recovery and another admin must act on it

### Requirement: Dismissing a Recovery Request
`POST /admin/recovery-requests/:id/dismiss` MUST close one open request in the admin's tenant without changing the user's account or any issued recovery. It MUST enforce `authRateLimit` and does not need step-up. (Governs `BR-02`, `BR-16`, `US-A03`; Status: Implemented)

#### Scenario: Dismiss an open request
- **WHEN** a tenant admin dismisses an open request
- **THEN** it is no longer listed, `recovery_request_dismissed` is recorded, and the user can make a new request

#### Scenario: Request already closed or foreign
- **WHEN** the request ID is unknown, expired, already closed, or in another tenant
- **THEN** the Worker returns HTTP `404` and records nothing

#### Scenario: Two admins dismiss at once
- **WHEN** two admins dismiss the same request at the same time
- **THEN** exactly one succeeds and one event is recorded
