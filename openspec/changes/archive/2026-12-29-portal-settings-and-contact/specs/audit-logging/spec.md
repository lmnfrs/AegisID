## ADDED Requirements

### Requirement: Contact Change Audit Events
Changing the tenant's contact details MUST record `tenant_contact_updated` with the acting admin. The event MUST NOT contain the contact values. (Governs `BR-16`, `US-A05`, `US-A06`; Status: Implemented)

#### Scenario: Admin reviews contact changes
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by `kind=tenant_contact_updated`
- **THEN** the Worker returns the matching events with `actorUserId` and `actorName`
