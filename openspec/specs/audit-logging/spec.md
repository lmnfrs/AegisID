# Audit and Activity Logging

## Purpose

Define tenant-scoped security event persistence in `activity_events`, personal activity history under `/t/:slug/api/v1/dash/activity`, tenant audit inspection under `/t/:slug/api/v1/admin/audit`, and strict secret hygiene.

## Requirements

### Requirement: Tenant-Scoped Activity Event Persistence and Secret Hygiene
Security events MUST be stored in `activity_events` scoped to `tenant_id` (the kinds listed under `BR-16` in the traceability matrix) and MUST NEVER contain raw cookies, JWTs, challenges, magic-link tokens, TOTP secrets, or public keys. Each new event MUST store the IP address (from `CF-Connecting-IP` only) and user agent (at most 512 characters) of the request that caused it, or `NULL` when absent. (Governs `BR-01`, `BR-16`, `US-U08`, `US-A05`; Status: Implemented)

#### Scenario: AC-A05.1 — Complete tenant-scoped audit trail query
- **WHEN** a tenant admin calls `GET /t/:slug/api/v1/admin/audit`
- **THEN** the Worker returns paginated events strictly filtered to `session.tenantId` including `actorUserId`, `actorName`, `subjectUserId`, `kind`, `createdAt`, `country`, `passkeyName`, `authenticatorAttachment`, `serviceId`, `serviceName`, `ipAddress`, and `userAgent` with `Cache-Control: no-store`

#### Scenario: AC-A05.2 — Audit log filtering, sorting, and secret hygiene
- **WHEN** a tenant admin queries `GET /t/:slug/api/v1/admin/audit` with `page`, `pageSize` (1–100), `date` (`YYYY-MM-DD`), `sort` (`newest|oldest`), `kind`, `status` (`success|failed`), or search `q` (≤256 chars)
- **THEN** the Worker validates parameters (HTTP `400` on invalid input), returns matching tenant-scoped events, and never leaks raw tokens or secrets. Only successful events are recorded, so `status=failed` returns no events.

#### Scenario: Request details are for admins only
- **WHEN** a user calls `GET /t/:slug/api/v1/dash/activity`
- **THEN** the events contain neither the IP address nor the user agent

#### Scenario: Forwarded header is ignored
- **WHEN** a request carries `X-Forwarded-For` but no `CF-Connecting-IP`
- **THEN** the event is stored with no IP address

### Requirement: Personal Sign-In and OIDC Activity History
Signed-in users MUST be able to view their own sign-in and OIDC authorization history via `GET /t/:slug/api/v1/dash/activity`, filtered strictly to `session.tenantId`, `subject_user_id = session.userId`, and `kind IN ('sign_in', 'oidc_authorized')`, omitting admin-only actor fields. (Governs `BR-02`, `BR-16`, `US-U08`; Status: Implemented)

#### Scenario: AC-U08.1 — View personal sign-in and OIDC activity history
- **WHEN** a signed-in user calls `GET /t/:slug/api/v1/dash/activity` with optional `page`, `pageSize`, `date`, `sort`, `kind`, or `status` filters
- **THEN** the Worker returns only that user's own `sign_in` and `oidc_authorized` events within their tenant with `Cache-Control: no-store`

### Requirement: Assisted Recovery Audit Events
Issuing and cancelling an assisted recovery MUST record `recovery_issued` and `recovery_cancelled` in `activity_events` with the acting admin and the affected user, in the same batch as the change. Events MUST NOT contain the link token or its hash. (Governs `BR-16`, `US-A03`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews assisted recovery events
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by `kind=recovery_issued` or `kind=recovery_cancelled`
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName` and `subjectUserId`

### Requirement: Account Change Audit Events
Status and role changes MUST record `user_suspended`, `user_reactivated`, `admin_granted` or `admin_revoked` in `activity_events` with the acting admin and the affected user, in the same batch as the change. (Governs `BR-16`, `US-A01`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews account changes
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by one of these kinds
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName` and `subjectUserId`

### Requirement: Application Change Audit Events
Editing an app MUST record `oidc_client_updated` when its name, redirect URI or scopes change, and `oidc_client_disabled` or `oidc_client_enabled` when its status changes, in the same batch as the change. A request that changes nothing MUST NOT record an event. (Governs `BR-16`, `US-A04`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews app changes
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by one of these kinds
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName`, `serviceId` and `serviceName`

### Requirement: Request Detail Retention
A daily scheduled job MUST clear the IP address and user agent of events older than 90 days, in every tenant. It MUST NOT delete events or change any other field. (Governs `BR-16`, `US-A05`; Status: Implemented)

#### Scenario: Old request details are cleared
- **WHEN** the job runs with one event 91 days old and one 89 days old
- **THEN** the older event keeps all its fields except the IP address and user agent, and the newer event is unchanged

### Requirement: Contact Change Audit Events
Changing the tenant's contact details MUST record `tenant_contact_updated` with the acting admin. The event MUST NOT contain the contact values. (Governs `BR-16`, `US-A05`, `US-A06`; Status: Implemented)

#### Scenario: Admin reviews contact changes
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by `kind=tenant_contact_updated`
- **THEN** the Worker returns the matching events with `actorUserId` and `actorName`

### Requirement: Recovery Request Audit Events
Dismissing an assisted recovery request MUST record `recovery_request_dismissed` in `activity_events` with the acting admin and the affected user, in the same batch as the change. Making a request MUST NOT record an event, because the requester is not authenticated. (Governs `BR-16`, `US-A03`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews dismissed requests
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by `kind=recovery_request_dismissed`
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName` and `subjectUserId`

#### Scenario: Unauthenticated request
- **WHEN** someone submits an assisted recovery request
- **THEN** no event is added to `activity_events`
