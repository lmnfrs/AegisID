# Spec Delta

## ADDED Requirements

### Requirement: Recovery Request Audit Events
Dismissing an assisted recovery request MUST record `recovery_request_dismissed` in `activity_events` with the acting admin and the affected user, in the same batch as the change. Making a request MUST NOT record an event, because the requester is not authenticated. (Governs `BR-16`, `US-A03`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews dismissed requests
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by `kind=recovery_request_dismissed`
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName` and `subjectUserId`

#### Scenario: Unauthenticated request
- **WHEN** someone submits an assisted recovery request
- **THEN** no event is added to `activity_events`
