# Tenancy and Access Control

## Purpose

Define path-based multi-tenancy, per-tenant data isolation in Cloudflare D1, server-side role-based access control, CSRF protection on cookie routes, and dev-route gating.

## Requirements

### Requirement: Tenant-Scoped Entity Persistence and Isolation
Every tenant-owned table in Cloudflare D1 MUST bind rows to `tenant_id` via foreign keys or composite keys `(tenant_id, user_id)` / `(tenant_id, client_id)`. All queries and mutations MUST filter by the route- or session-resolved `tenant_id`, and session cookies MUST be scoped to `Path=/t/<slug>`. (Governs `BR-01`, `BR-02`; Status: Implemented)

#### Scenario: Path-based tenant routing and issuer scoping
- **WHEN** a client accesses a tenant API or OIDC discovery endpoint under `/t/:slug/...`
- **THEN** the Worker validates `slug` against `/^[a-z0-9-]{1,63}$/`, resolves `tenant_id` from `tenants`, and derives the tenant OIDC issuer as `<origin>/t/<slug>`

#### Scenario: Tenant cookie isolation
- **WHEN** a user signs in to tenant A and tenant B on the same origin
- **THEN** each session cookie uses `Path=/t/<slug>` (`__Secure-aegis_session` over HTTPS, `aegis_session` over local HTTP) and the server verifies `sessions.tenant_id = tenantId`

#### Scenario: Cross-tenant access rejection
- **WHEN** a signed-in user or admin from tenant A invokes `/t/<b>/api/v1/dash/*` or `/t/<b>/api/v1/admin/*`
- **THEN** `requireSession` rejects the request with HTTP `401` and never returns records belonging to tenant B

### Requirement: Server-Side Role-Based Access Control
Each tenant user MUST hold a server-side role (`user` or `admin`, default `user`) read from `users.role` per request in `getSession`. All `/dash/*` routes MUST require `requireSession` and all `/admin/*` routes MUST require `requireSession` then `requireAdmin` (deny-by-default); frontend guards are UX only. (Governs `BR-03`, `US-A01`; Status: Implemented)

#### Scenario: AC-A01.1 — Server-side authorization and tenant isolation
- **WHEN** an authenticated user with role `user` calls any endpoint under `/t/:slug/api/v1/admin/*`
- **THEN** `requireAdmin` rejects the request with HTTP `403 Forbidden` and `Cache-Control: no-store`

#### Scenario: Live role enforcement on server
- **WHEN** a user's `users.role` value changes in D1 while they hold an active session
- **THEN** the next request loads the updated role from `users` in `getSession` and enforces it immediately without trusting client input

### Requirement: CSRF Protection on Cookie-Authenticated Routes
Every non-GET and non-HEAD request to cookie-authenticated `/t/:slug/api/v1/dash/*` and `/t/:slug/api/v1/admin/*` routes MUST include `Content-Type: application/json`, in addition to `SameSite=Lax` cookies. (Governs `BR-18`, `US-U04`, `US-A01`; Status: Implemented)

#### Scenario: Reject non-JSON cookie-authenticated mutation
- **WHEN** a client sends a `POST`, `PATCH`, or `DELETE` request to `/dash/*` or `/admin/*` without `Content-Type: application/json`
- **THEN** `requireSession` rejects the request with HTTP `415 Unsupported Media Type`

### Requirement: Environment Separation and Worker Routing Boundaries
Unauthenticated development routes MUST mount only when `DEV` or `VITE_SHOW_DEV === "true"`. Every Worker-handled route MUST appear in `assets.runWorkerFirst` in `cloudflare.config.ts`, and preview deployments MUST declare their own bindings and single-label wildcard `RP_ORIGIN` validation. (Governs `BR-20`; Status: Implemented)

#### Scenario: Dev routes disabled in production builds
- **WHEN** the application is built without `DEV` or `VITE_SHOW_DEV=true`
- **THEN** `/api/v1/dev/*`, `/t/:slug/api/v1/dev/auth/*`, and `/t/:slug/api/v1/email/*` are not mounted

#### Scenario: Preview wildcard origin fails closed
- **WHEN** a preview deployment with `RP_ORIGIN = "https://*.aegis.lmnfrs.org"` receives a multi-label subdomain or non-HTTPS request
- **THEN** `expectedOrigin` does not match the request origin and WebAuthn verification fails closed
