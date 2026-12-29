# Spec Delta

## ADDED Requirements

### Requirement: Account Change Audit Events
Status and role changes MUST record `user_suspended`, `user_reactivated`, `admin_granted` or `admin_revoked` in `activity_events` with the acting admin and the affected user, in the same batch as the change. (Governs `BR-16`, `US-A01`, `US-A05`; Status: Implemented)

#### Scenario: Admin reviews account changes
- **WHEN** a tenant admin filters `GET /t/:slug/api/v1/admin/audit` by one of these kinds
- **THEN** the Worker returns the matching events with `actorUserId`, `actorName` and `subjectUserId`
