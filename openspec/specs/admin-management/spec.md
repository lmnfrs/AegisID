# Tenant Administration

## Purpose

Define tenant-scoped administrative capabilities under `/t/:slug/api/v1/admin/*` guarded by `requireSession` and `requireAdmin`: admin access verification, paginated user directory with secret redaction, OIDC app management, enrollment approval, assisted recovery, and suspension and role workflows.

## Requirements

### Requirement: Admin Access Check and Tenant-Scoped User Directory with Secret Redaction
`GET /admin/ping` MUST confirm admin role (`{ ok: true, role: "admin" }`). `GET /admin/users` MUST return paginated users strictly within `session.tenantId` with search/date/role/status filters and non-sensitive auth metadata (`passkeyCount`, `totpEnabled`, `lastLoginAt`, `emailVerified`, and top-level `activeAdminCount`), never exposing TOTP ciphertexts or raw public keys. (Governs `BR-02`, `BR-03`, `BR-04`, `US-A01`; Status: Implemented)

#### Scenario: AC-A01.4 — Sensitive credential redaction in admin user responses
- **WHEN** a tenant admin calls `GET /t/:slug/api/v1/admin/users`
- **THEN** the Worker returns paginated user rows scoped to `session.tenantId` with `Cache-Control: no-store`, including only `status`, `totpEnabled`, `passkeyCount`, and `lastLoginAt`, and omitting `totp_secret_enc` and raw `public_key` bytes

### Requirement: Tenant-Scoped User Provisioning, Disabling, and Role Assignment
Tenant admins MUST be able to provision new users, edit profile metadata, suspend/disable accounts (`users.status = 'suspended'`) while retaining `activity_events`, and change `users.role` (`admin` | `user`) strictly within their tenant, writing audit events for each mutation. (Governs `BR-03`, `BR-04`, `BR-07`, `BR-16`, `US-A01`; Status: Partial — editing profile metadata is Planned)

#### Scenario: AC-A01.2 — Account creation and suspension within tenant
- **WHEN** a tenant admin creates a user or suspends an existing user within their tenant
- **THEN** the new user starts without passkeys (`pending_enrollment`), suspended users (`status = 'suspended'`) are blocked from signing in, and historic audit logs remain intact

#### Scenario: AC-A01.3 — Tenant role assignment and audit trail
- **WHEN** a tenant admin updates a same-tenant user's role between `admin` and `user`
- **THEN** the updated role persists in `users.role`, applies on the next request, and writes an audit event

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

### Requirement: Bulk Enrollment Invitations
`POST /admin/users/invitations` MUST accept 1 to 50 distinct user IDs and MUST issue each eligible user their own enrollment link under the same rules as a single invitation. It MUST require `authRateLimit` and step-up, and MUST NOT return any link or token. (Governs `BR-02`, `BR-07`, `BR-12`, `BR-16`, `BR-17`, `US-A02`; Status: Implemented)

#### Scenario: AC-A02.3 — Invite several pending users
- **WHEN** a tenant admin with an open step-up window submits several pending users of the tenant
- **THEN** each user is emailed a different single-use link valid for 24 hours, each earlier link stops working, and one `user_invited` event is recorded per user

#### Scenario: Unknown or foreign user in the list
- **WHEN** any ID does not belong to the admin's tenant
- **THEN** the Worker returns HTTP `404`, sends no email and changes no invitation

#### Scenario: User who cannot be invited
- **WHEN** a listed user is suspended, has no email address or already has a passkey
- **THEN** that user is reported as skipped with no email, invitation or event, and the other users are still invited

#### Scenario: Invalid list
- **WHEN** the list is missing, empty, longer than 50, or contains a duplicate or invalid ID
- **THEN** the Worker returns HTTP `400` and sends no email

#### Scenario: Step-up closed
- **WHEN** the admin's step-up window is closed
- **THEN** the Worker returns HTTP `403` and sends no email

### Requirement: Bulk Invitation Results
The response to a bulk invitation MUST report each listed user as exactly one of sent, failed or skipped. A failed email MUST NOT stop the remaining emails or undo those already sent. (Governs `BR-12`, `BR-16`, `US-A02`; Status: Implemented)

#### Scenario: Some emails fail
- **WHEN** sending fails for some of the users
- **THEN** the Worker returns HTTP `200`, lists those users as failed and the others as sent, and the admin can invite the failed users again

#### Scenario: Every email fails
- **WHEN** sending fails for every eligible user
- **THEN** the Worker returns HTTP `200` with an empty sent list, and the admin UI shows an error instead of a success message

### Requirement: Bulk Invitation Confirmation
Before sending, the admin UI MUST list every recipient by name and email address, MUST state that earlier links stop working, and MUST require the admin to confirm that they verified the identity of all listed users. (Governs `BR-07`, `US-A02`; Status: Implemented)

#### Scenario: Mixed selection
- **WHEN** the admin selects two or more pending users together with active or disabled users
- **THEN** the dialog lists only the users who can be invited and states how many were left out

#### Scenario: Too many users selected
- **WHEN** more than 50 pending users are selected
- **THEN** the dialog asks the admin to select fewer and does not allow sending

#### Scenario: Retry after failure
- **WHEN** some emails failed
- **THEN** the page states how many were sent and how many failed, and only the failed users stay selected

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

### Requirement: Step-Up for Application Registration
`POST /t/:slug/api/v1/admin/services` MUST require `authRateLimit` and an open step-up window, like editing an app. (Governs `BR-17`, `US-A04`; Status: Implemented)

#### Scenario: Registration without step-up
- **WHEN** a tenant admin calls `POST /t/:slug/api/v1/admin/services` while the step-up window is closed
- **THEN** the Worker returns HTTP `403` and stores no app and no event

### Requirement: Tenant Contact Management
`PUT /t/:slug/api/v1/admin/contact` MUST require an admin session, `authRateLimit` and step-up, and replace the contact email, phone, link and note of `session.tenantId`. It MUST record `tenant_contact_updated` in the same batch when a value changes. (Governs `BR-02`, `BR-16`, `BR-17`, `US-A06`; Status: Implemented)

#### Scenario: AC-A06.1 — Update contact details
- **WHEN** a tenant admin with an open step-up window saves valid details
- **THEN** users of that tenant see them on their next request, one event is recorded, and other tenants are unchanged

#### Scenario: AC-A06.2 — Reject invalid contact details
- **WHEN** the request has a link that is not `https:` or contains credentials, an invalid email or phone, a note over 500 characters, or a missing or unknown field
- **THEN** the Worker returns HTTP `400` and changes nothing

#### Scenario: Saving without changes
- **WHEN** an admin saves the values that are already stored
- **THEN** the response has `changed: false` and no event is recorded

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
