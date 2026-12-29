## ADDED Requirements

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
