## ADDED Requirements

### Requirement: Tenant Contact Details
`GET /t/:slug/api/v1/dash/contact` MUST return the contact email, phone, link and note of the session's tenant to any signed-in user, with `Cache-Control: no-store`. Unset values MUST be `null`. (Governs `BR-02`, `US-U09`; Status: Implemented)

#### Scenario: AC-U09.1 — View the organization's contact details
- **WHEN** a signed-in user opens Contact Us
- **THEN** the page shows the values their own tenant's admin entered, or tells them to contact their administrator when none are set

### Requirement: Tenants Remembered in the Browser
The portal SHALL list tenants signed in to on the same browser, storing only their slug and name, and SHALL let the user remove them. The list MUST NOT grant access: opening a tenant runs its normal session check. The server MUST NOT reveal a user's accounts in other tenants. (Governs `BR-02`, `US-U09`; Status: Implemented)

#### Scenario: AC-U09.2 — Switch between tenants
- **WHEN** a user who has signed in to two tenants on this browser picks the other one in the tenant menu
- **THEN** its portal opens if that session is still valid, and its sign-in page opens otherwise
