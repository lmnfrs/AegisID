# Spec Delta

## ADDED Requirements

### Requirement: Application Change Audit Events
Editing an app MUST record `oidc_client_updated` when its name, redirect URI or scopes change, and `oidc_client_disabled` or `oidc_client_enabled` when its status changes, in the same batch as the change. A request that changes nothing MUST NOT record an event. (Governs `BR-16`, `US-A04`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews app changes
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by one of these kinds
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName`, `serviceId` and `serviceName`
