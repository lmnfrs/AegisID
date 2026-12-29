# Spec Delta

## ADDED Requirements

### Requirement: Assisted Recovery Audit Events
Issuing and cancelling an assisted recovery MUST record `recovery_issued` and `recovery_cancelled` in `activity_events` with the acting admin and the affected user, in the same batch as the change. Events MUST NOT contain the link token or its hash. (Governs `BR-16`, `US-A03`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews assisted recovery events
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by `kind=recovery_issued` or `kind=recovery_cancelled`
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName` and `subjectUserId`
