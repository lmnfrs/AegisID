## MODIFIED Requirements

### Requirement: Tenant-Scoped Activity Event Persistence and Secret Hygiene
Security events MUST be stored in `activity_events` scoped to `tenant_id` (`sign_in`, `oidc_authorized`, `oidc_client_registered`, `passkey_recovered`) and MUST NEVER contain raw cookies, JWTs, challenges, magic-link tokens, TOTP secrets, or public keys. Each new event MUST store the IP address (from `CF-Connecting-IP` only) and user agent (at most 512 characters) of the request that caused it, or `NULL` when absent. (Governs `BR-01`, `BR-16`, `US-U08`, `US-A05`; Status: Implemented)

#### Scenario: AC-A05.1 — Complete tenant-scoped audit trail query
- **WHEN** a tenant admin calls `GET /t/:slug/api/v1/admin/audit`
- **THEN** the Worker returns paginated events strictly filtered to `session.tenantId` including `actorUserId`, `actorName`, `subjectUserId`, `kind`, `createdAt`, `country`, `passkeyName`, `authenticatorAttachment`, `serviceId`, `serviceName`, `ipAddress`, and `userAgent` with `Cache-Control: no-store`

#### Scenario: AC-A05.2 — Audit log filtering, sorting, and secret hygiene
- **WHEN** a tenant admin queries `GET /t/:slug/api/v1/admin/audit` with `page`, `pageSize` (1–100), `date` (`YYYY-MM-DD`), `sort` (`newest|oldest`), `kind`, `status` (`success|failed`), or search `q` (≤256 chars)
- **THEN** the Worker validates parameters (HTTP `400` on invalid input), returns matching tenant-scoped events, and never leaks raw tokens or secrets

#### Scenario: Request details are for admins only
- **WHEN** a user calls `GET /t/:slug/api/v1/dash/activity`
- **THEN** the events contain neither the IP address nor the user agent

#### Scenario: Forwarded header is ignored
- **WHEN** a request carries `X-Forwarded-For` but no `CF-Connecting-IP`
- **THEN** the event is stored with no IP address

## ADDED Requirements

### Requirement: Request Detail Retention
A daily scheduled job MUST clear the IP address and user agent of events older than 90 days, in every tenant. It MUST NOT delete events or change any other field. (Governs `BR-16`, `US-A05`; Status: Implemented)

#### Scenario: Old request details are cleared
- **WHEN** the job runs with one event 91 days old and one 89 days old
- **THEN** the older event keeps all its fields except the IP address and user agent, and the newer event is unchanged
