## ADDED Requirements

### Requirement: Step-Up for Application Registration
`POST /t/:slug/api/v1/admin/services` MUST require `authRateLimit` and an open step-up window, like editing an app. (Governs `BR-17`, `US-A04`; Status: Implemented)

#### Scenario: Registration without step-up
- **WHEN** a tenant admin calls `POST /t/:slug/api/v1/admin/services` while the step-up window is closed
- **THEN** the Worker returns HTTP `403` and stores no app and no event
