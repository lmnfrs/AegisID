# Spec Delta

## ADDED Requirements

### Requirement: Bulk Enrollment Invitations
`POST /admin/users/invitations` MUST accept 1 to 50 distinct user IDs and MUST issue each eligible user their own enrollment link under the same rules as a single invitation. It MUST require `authRateLimit` and step-up, and MUST NOT return any link or token. (Governs `BR-02`, `BR-07`, `BR-12`, `BR-16`, `BR-17`, `US-A02`; Status: Implemented)

#### Scenario: AC-A02.3 — Invite several pending users
- **WHEN** a tenant admin with an open step-up window submits several pending users of the tenant
- **THEN** each user is emailed a different single-use link valid for 24 hours, each earlier link stops working, and one `user_invited` event is recorded per user

#### Scenario: Unknown or foreign user in the list
- **WHEN** any ID does not belong to the admin's tenant
- **THEN** the Worker returns HTTP `404`, sends no email and changes no invitation

#### Scenario: User who cannot be invited
- **WHEN** a listed user is suspended, has no email address or already has a passkey
- **THEN** that user is reported as skipped with no email, invitation or event, and the other users are still invited

#### Scenario: Invalid list
- **WHEN** the list is missing, empty, longer than 50, or contains a duplicate or invalid ID
- **THEN** the Worker returns HTTP `400` and sends no email

#### Scenario: Step-up closed
- **WHEN** the admin's step-up window is closed
- **THEN** the Worker returns HTTP `403` and sends no email

### Requirement: Bulk Invitation Results
The response to a bulk invitation MUST report each listed user as exactly one of sent, failed or skipped. A failed email MUST NOT stop the remaining emails or undo those already sent. (Governs `BR-12`, `BR-16`, `US-A02`; Status: Implemented)

#### Scenario: Some emails fail
- **WHEN** sending fails for some of the users
- **THEN** the Worker returns HTTP `200`, lists those users as failed and the others as sent, and the admin can invite the failed users again

#### Scenario: Every email fails
- **WHEN** sending fails for every eligible user
- **THEN** the Worker returns HTTP `200` with an empty sent list, and the admin UI shows an error instead of a success message

### Requirement: Bulk Invitation Confirmation
Before sending, the admin UI MUST list every recipient by name and email address, MUST state that earlier links stop working, and MUST require the admin to confirm that they verified the identity of all listed users. (Governs `BR-07`, `US-A02`; Status: Implemented)

#### Scenario: Mixed selection
- **WHEN** the admin selects two or more pending users together with active or disabled users
- **THEN** the dialog lists only the users who can be invited and states how many were left out

#### Scenario: Too many users selected
- **WHEN** more than 50 pending users are selected
- **THEN** the dialog asks the admin to select fewer and does not allow sending

#### Scenario: Retry after failure
- **WHEN** some emails failed
- **THEN** the page states how many were sent and how many failed, and only the failed users stay selected
